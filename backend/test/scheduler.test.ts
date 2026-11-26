import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { bearer, makeApp, resetDb } from './helpers.js';
import { fakeWuzapi, type FakeServer } from './fakes.js';
import { scenario, wuzMsg } from './scenario.js';
import { prisma } from '../src/db.js';
import { runScheduler } from '../src/services/scheduler.js';

let app: FastifyInstance;
let wuz: FakeServer;
beforeAll(async () => { app = await makeApp({ PUBLIC_API_URL: 'http://api.test' }); });
afterAll(async () => { await app.close(); });
beforeEach(async () => { await resetDb(); wuz = await fakeWuzapi('ADM'); });
afterEach(async () => { await wuz.close(); });

const sends = () => wuz.calls.filter((c) => c.path === '/chat/send/text').map((c) => ({ to: c.body.Phone as string, body: c.body.Body as string }));
const inMin = (m: number, from = Date.now()) => new Date(from + m * 60_000);

async function contact(tenantId: number, name: string, number: string) {
  return prisma.contact.create({ data: { tenantId, name, number } });
}

describe('mensagens agendadas', () => {
  it('sai só na hora marcada, fica registrada e marcada como enviada', async () => {
    const { s, agent } = await scenario(app, wuz);
    const c = await contact(s.acme.id, 'Rita', '5511911112222');
    const r = await app.inject({ method: 'POST', url: '/scheduled-messages', headers: bearer(agent.token), payload: { contactId: c.id, body: 'Lembrete: sua consulta é amanhã', sendAt: inMin(30).toISOString() } });
    expect(r.statusCode).toBe(201);
    await runScheduler(app, inMin(10));
    expect(sends()).toEqual([]);
    await runScheduler(app, inMin(31));
    expect(sends()).toEqual([{ to: '5511911112222', body: 'Lembrete: sua consulta é amanhã' }]);
    expect(await prisma.scheduledMessage.findFirstOrThrow()).toMatchObject({ status: 'SENT' });
    expect(await prisma.message.count({ where: { body: 'Lembrete: sua consulta é amanhã', fromMe: true } })).toBe(1);
    await runScheduler(app, inMin(60));
    expect(sends()).toHaveLength(1);
  });

  it('cancelar impede o envio; falha do motor fica registrada', async () => {
    const { s, agent } = await scenario(app, wuz);
    const c = await contact(s.acme.id, 'Rita', '5511911112222');
    const a = (await app.inject({ method: 'POST', url: '/scheduled-messages', headers: bearer(agent.token), payload: { contactId: c.id, body: 'A', sendAt: inMin(5).toISOString() } })).json();
    await app.inject({ method: 'POST', url: `/scheduled-messages/${a.id}/cancel`, headers: bearer(agent.token) });
    await app.inject({ method: 'POST', url: '/scheduled-messages', headers: bearer(agent.token), payload: { contactId: c.id, body: 'B', sendAt: inMin(5).toISOString() } });
    wuz.state.failSend = true;
    await runScheduler(app, inMin(6));
    const rows = await prisma.scheduledMessage.findMany({ orderBy: { id: 'asc' } });
    expect(rows.map((x) => x.status)).toEqual(['CANCELED', 'FAILED']);
    expect(rows[1].error).toBeTruthy();
  });

  it('recusa data no passado e contato de outra empresa', async () => {
    const { s, agent, adm } = await scenario(app, wuz);
    const c = await contact(s.acme.id, 'Rita', '5511911112222');
    const other = await contact(s.other.id, 'X', '5511900000000');
    expect((await app.inject({ method: 'POST', url: '/scheduled-messages', headers: bearer(agent.token), payload: { contactId: c.id, body: 'A', sendAt: inMin(-10).toISOString() } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/scheduled-messages', headers: bearer(adm.token), payload: { contactId: other.id, body: 'A', sendAt: inMin(5).toISOString() } })).statusCode).toBe(404);
  });
});

describe('campanhas', () => {
  async function setup() {
    const sc = await scenario(app, wuz);
    const tag = (await app.inject({ method: 'POST', url: '/tags', headers: bearer(sc.adm.token), payload: { name: 'Clientes' } })).json();
    const ana = await contact(sc.s.acme.id, 'Ana Souza', '5511900000001');
    const bia = await contact(sc.s.acme.id, 'Bia Lima', '5511900000002');
    await contact(sc.s.acme.id, 'Fora', '5511900000003');
    for (const c of [ana, bia]) await prisma.contact.update({ where: { id: c.id }, data: { tags: { connect: { id: tag.id } } } });
    return { ...sc, tag };
  }

  it('envia para o público da etiqueta, um de cada vez, com intervalo e nome personalizado', async () => {
    const { adm, conn, tag } = await setup();
    const cr = await app.inject({
      method: 'POST', url: '/campaigns', headers: bearer(adm.token),
      payload: { name: 'Black Friday', connectionId: conn.id, message: 'Oi {{primeiro_nome}}! Promoção hoje.', tagIds: [tag.id], delayMinSec: 60, delayMaxSec: 60 },
    });
    expect(cr.statusCode).toBe(201);
    expect(cr.json()).toMatchObject({ status: 'DRAFT', total: 2 });
    const id = cr.json().id;
    const t0 = Date.now();
    await app.inject({ method: 'POST', url: `/campaigns/${id}/start`, headers: bearer(adm.token) });
    await runScheduler(app, new Date(t0 + 1000));
    expect(sends()).toEqual([{ to: '5511900000001', body: 'Oi Ana! Promoção hoje.' }]);
    await runScheduler(app, new Date(t0 + 30_000)); // antes do intervalo
    expect(sends()).toHaveLength(1);
    await runScheduler(app, new Date(t0 + 62_000));
    expect(sends().at(-1)).toEqual({ to: '5511900000002', body: 'Oi Bia! Promoção hoje.' });
    await runScheduler(app, new Date(t0 + 130_000));
    const c = (await app.inject({ method: 'GET', url: `/campaigns/${id}`, headers: bearer(adm.token) })).json();
    expect(c).toMatchObject({ status: 'DONE', sent: 2, failed: 0, pending: 0 });
  });

  it('pausar segura os envios; retomar continua', async () => {
    const { adm, conn, tag } = await setup();
    const id = (await app.inject({ method: 'POST', url: '/campaigns', headers: bearer(adm.token), payload: { name: 'X', connectionId: conn.id, message: 'oi', tagIds: [tag.id], delayMinSec: 10, delayMaxSec: 10 } })).json().id;
    const t0 = Date.now();
    await app.inject({ method: 'POST', url: `/campaigns/${id}/start`, headers: bearer(adm.token) });
    await runScheduler(app, new Date(t0 + 1000));
    await app.inject({ method: 'POST', url: `/campaigns/${id}/pause`, headers: bearer(adm.token) });
    await runScheduler(app, new Date(t0 + 60_000));
    expect(sends()).toHaveLength(1);
    await app.inject({ method: 'POST', url: `/campaigns/${id}/start`, headers: bearer(adm.token) });
    await runScheduler(app, new Date(t0 + 120_000));
    expect(sends()).toHaveLength(2);
  });

  it('não inicia com conexão desconectada nem sem público; só supervisor+', async () => {
    const { adm, agent, conn, tag } = await setup();
    expect((await app.inject({ method: 'POST', url: '/campaigns', headers: bearer(agent.token), payload: { name: 'X', connectionId: conn.id, message: 'oi', tagIds: [tag.id] } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/campaigns', headers: bearer(adm.token), payload: { name: 'X', connectionId: conn.id, message: 'oi', tagIds: [] } })).statusCode).toBe(400);
    const id = (await app.inject({ method: 'POST', url: '/campaigns', headers: bearer(adm.token), payload: { name: 'X', connectionId: conn.id, message: 'oi', tagIds: [tag.id] } })).json().id;
    await prisma.connection.update({ where: { id: conn.id }, data: { status: 'DISCONNECTED' } });
    const r = await app.inject({ method: 'POST', url: `/campaigns/${id}/start`, headers: bearer(adm.token) });
    expect(r.statusCode).toBe(400);
    expect(r.json().code).toBe('CONNECTION_OFFLINE');
  });

  it('início agendado: não envia antes da data', async () => {
    const { adm, conn, tag } = await setup();
    const startAt = inMin(60);
    const id = (await app.inject({ method: 'POST', url: '/campaigns', headers: bearer(adm.token), payload: { name: 'X', connectionId: conn.id, message: 'oi', tagIds: [tag.id], startAt: startAt.toISOString() } })).json().id;
    await app.inject({ method: 'POST', url: `/campaigns/${id}/start`, headers: bearer(adm.token) });
    await runScheduler(app, inMin(30));
    expect(sends()).toEqual([]);
    await runScheduler(app, inMin(61));
    expect(sends()).toHaveLength(1);
  });
});

describe('follow-up automático', () => {
  it('cliente sem responder depois do prazo recebe um lembrete, uma vez só', async () => {
    const { adm, agent, hook } = await scenario(app, wuz);
    await app.inject({ method: 'PUT', url: '/tenant-settings', headers: bearer(adm.token), payload: { followUp: { enabled: true, afterMinutes: 60, message: 'Oi! Ainda posso te ajudar?' } } });
    await hook(wuzMsg('M1', '5511999990000@s.whatsapp.net', 'Quanto custa?'));
    const t = await prisma.ticket.findFirstOrThrow();
    await app.inject({ method: 'POST', url: `/tickets/${t.id}/messages`, headers: bearer(agent.token), payload: { body: 'Custa R$ 50.' } });
    await runScheduler(app, inMin(30));
    expect(sends().map((x) => x.body)).toEqual(['Custa R$ 50.']);
    await runScheduler(app, inMin(61));
    expect(sends().at(-1)!.body).toBe('Oi! Ainda posso te ajudar?');
    await runScheduler(app, inMin(200));
    expect(sends()).toHaveLength(2);
  });

  it('se o cliente respondeu, não manda; desligado não manda', async () => {
    const { adm, agent, hook } = await scenario(app, wuz);
    await hook(wuzMsg('M1', '5511999990000@s.whatsapp.net', 'Quanto custa?'));
    const t = await prisma.ticket.findFirstOrThrow();
    await app.inject({ method: 'POST', url: `/tickets/${t.id}/messages`, headers: bearer(agent.token), payload: { body: 'Custa R$ 50.' } });
    await runScheduler(app, inMin(120)); // desligado
    expect(sends()).toHaveLength(1);
    await app.inject({ method: 'PUT', url: '/tenant-settings', headers: bearer(adm.token), payload: { followUp: { enabled: true, afterMinutes: 60, message: 'Oi?' } } });
    await hook(wuzMsg('M2', '5511999990000@s.whatsapp.net', 'Ok, vou pensar'));
    await runScheduler(app, inMin(120));
    expect(sends()).toHaveLength(1);
  });
});
