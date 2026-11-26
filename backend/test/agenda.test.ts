import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { bearer, makeApp, resetDb } from './helpers.js';
import { fakeWuzapi, type FakeServer } from './fakes.js';
import { scenario } from './scenario.js';
import { prisma } from '../src/db.js';
import { computeSlots, normalizePhone, zonedTime } from '../src/services/agenda.js';
import { runScheduler } from '../src/services/scheduler.js';

let app: FastifyInstance;
let wuz: FakeServer;
beforeAll(async () => { app = await makeApp({ PUBLIC_API_URL: 'http://api.test' }); });
afterAll(async () => { await app.close(); });
beforeEach(async () => { await resetDb(); wuz = await fakeWuzapi('ADM'); });
afterEach(async () => { await wuz.close(); });

const sends = () => wuz.calls.filter((c) => c.path === '/chat/send/text').map((c) => ({ to: c.body.Phone as string, body: c.body.Body as string }));
const allDay = { sun: [['00:00', '23:30']], mon: [['00:00', '23:30']], tue: [['00:00', '23:30']], wed: [['00:00', '23:30']], thu: [['00:00', '23:30']], fri: [['00:00', '23:30']], sat: [['00:00', '23:30']] };

describe('cálculo de horários', () => {
  it('converte horário local do fuso e respeita ocupados e antecedência', () => {
    expect(zonedTime('2026-11-30', '09:00', 'America/Sao_Paulo').toISOString()).toBe('2026-11-30T12:00:00.000Z');
    const page = { availability: { mon: [['09:00', '10:00']] }, timezone: 'America/Sao_Paulo', durationMin: 30, minNoticeHours: 2, maxDaysAhead: 1 };
    const now = new Date('2026-11-29T12:00:00Z'); // domingo
    expect(computeSlots(page, [], now)).toEqual([{ date: '2026-11-30', slots: ['2026-11-30T12:00:00.000Z', '2026-11-30T12:30:00.000Z'] }]);
    const busy = [{ startAt: new Date('2026-11-30T12:00:00Z'), endAt: new Date('2026-11-30T12:30:00Z') }];
    expect(computeSlots(page, busy, now)[0].slots).toEqual(['2026-11-30T12:30:00.000Z']);
    // Segunda 11:30 local: 09:00 e 09:30 já passaram da antecedência mínima.
    expect(computeSlots(page, [], new Date('2026-11-30T14:30:00Z'))).toEqual([]);
    expect(normalizePhone('(11) 91234-5678')).toBe('5511912345678');
  });
});

describe('agendamento pelo link público', () => {
  it('cliente agenda, vira contato, recebe confirmação e o horário some da lista', async () => {
    const { adm, s } = await scenario(app, wuz);
    const r = await app.inject({ method: 'POST', url: '/booking-pages', headers: bearer(adm.token), payload: { slug: 'Consulta-Rapida', title: 'Consulta rápida', durationMin: 30, availability: allDay, minNoticeHours: 0, maxDaysAhead: 2 } });
    expect(r.statusCode).toBe(201);
    expect(r.json().slug).toBe('consulta-rapida'); // endereço sempre em minúsculas
    expect((await app.inject({ method: 'POST', url: '/booking-pages', headers: bearer(adm.token), payload: { slug: 'com espaço', title: 'X' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/booking-pages', headers: bearer(adm.token), payload: { slug: 'consulta-rapida', title: 'Outra' } })).statusCode).toBe(409);

    const pub = (await app.inject({ method: 'GET', url: '/public/booking/consulta-rapida' })).json();
    expect(pub).toMatchObject({ title: 'Consulta rápida', company: 'Acme', durationMin: 30 });
    const slot = pub.days[0].slots[0];

    const book = await app.inject({ method: 'POST', url: '/public/booking/consulta-rapida', payload: { name: 'Joana Lima', phone: '(21) 99888-7766', startAt: slot } });
    expect(book.statusCode).toBe(201);
    expect(book.json().confirmationSent).toBe(true);
    const appt = await prisma.appointment.findFirstOrThrow({ include: { contact: true } });
    expect(appt).toMatchObject({ source: 'link', tenantId: s.acme.id, reminderHours: 24, contact: { number: '5521998887766', name: 'Joana Lima' } });
    expect(sends()).toHaveLength(1);
    expect(sends()[0].body).toMatch(/^Olá Joana! Seu horário "Consulta rápida" está marcado para/);

    const again = await app.inject({ method: 'POST', url: '/public/booking/consulta-rapida', payload: { name: 'Outro', phone: '11912345678', startAt: slot } });
    expect(again.statusCode).toBe(409);
    const pub2 = (await app.inject({ method: 'GET', url: '/public/booking/consulta-rapida' })).json();
    expect(pub2.days[0].slots).not.toContain(slot);

    // Horário fora da disponibilidade (minuto quebrado) é recusado.
    const odd = new Date(new Date(slot).getTime() + 7 * 60_000).toISOString();
    expect((await app.inject({ method: 'POST', url: '/public/booking/consulta-rapida', payload: { name: 'Outro', phone: '11912345678', startAt: odd } })).statusCode).toBe(409);

    await prisma.bookingPage.updateMany({ data: { active: false } });
    expect((await app.inject({ method: 'GET', url: '/public/booking/consulta-rapida' })).statusCode).toBe(404);
  });
});

describe('agenda interna, recepção e lembrete', () => {
  it('bloqueia conflito do mesmo profissional, muda situação e resume o dia', async () => {
    const { adm, s } = await scenario(app, wuz);
    const base = new Date(Date.now() + 2 * 3_600_000);
    base.setUTCMinutes(0, 0, 0);
    const mk = (startAt: Date, userId: number, title = 'Atendimento') =>
      app.inject({ method: 'POST', url: '/appointments', headers: bearer(adm.token), payload: { title, startAt: startAt.toISOString(), durationMin: 60, userId } });
    const a1 = await mk(base, s.agent.id);
    expect(a1.statusCode).toBe(201);
    expect((await mk(new Date(base.getTime() + 30 * 60_000), s.agent.id)).statusCode).toBe(409);
    expect((await mk(new Date(base.getTime() + 30 * 60_000), s.admin.id)).statusCode).toBe(201);
    expect((await mk(new Date(base.getTime() + 60 * 60_000), s.agent.id)).statusCode).toBe(201);

    const st = await app.inject({ method: 'POST', url: `/appointments/${a1.json().id}/status`, headers: bearer(adm.token), payload: { status: 'CHECKED_IN' } });
    expect(st.json().status).toBe('CHECKED_IN');

    const list = (await app.inject({ method: 'GET', url: `/appointments?from=${new Date(base.getTime() - 3_600_000).toISOString()}&to=${new Date(base.getTime() + 5 * 3_600_000).toISOString()}`, headers: bearer(adm.token) })).json();
    expect(list).toHaveLength(3);

    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(base);
    const day = (await app.inject({ method: 'GET', url: `/agenda/day?date=${date}`, headers: bearer(adm.token) })).json();
    expect(day.summary.byStatus.CHECKED_IN).toBe(1);
    expect(day.summary.total).toBeGreaterThanOrEqual(1);
  });

  it('manda o lembrete uma única vez, na antecedência configurada', async () => {
    const { adm, s } = await scenario(app, wuz);
    const c = await prisma.contact.create({ data: { tenantId: s.acme.id, name: 'Rita Souza', number: '5511911112222' } });
    const startAt = new Date(Date.now() + 30 * 3_600_000);
    const r = await app.inject({ method: 'POST', url: '/appointments', headers: bearer(adm.token), payload: { title: 'Prova do bolo', startAt: startAt.toISOString(), contactId: c.id, reminderHours: 24 } });
    expect(r.statusCode).toBe(201);
    await runScheduler(app, new Date());
    expect(sends()).toEqual([]);
    await runScheduler(app, new Date(Date.now() + 7 * 3_600_000));
    expect(sends()).toHaveLength(1);
    expect(sends()[0]).toMatchObject({ to: '5511911112222' });
    expect(sends()[0].body).toMatch(/^Olá Rita! Lembrete: "Prova do bolo" em/);
    await runScheduler(app, new Date(Date.now() + 8 * 3_600_000));
    expect(sends()).toHaveLength(1);
  });
});
