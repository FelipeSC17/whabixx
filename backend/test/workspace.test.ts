import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { bearer, login, makeApp, resetDb } from './helpers.js';
import { fakeWuzapi, type FakeServer } from './fakes.js';
import { scenario, wuzMsg } from './scenario.js';
import { prisma } from '../src/db.js';

let app: FastifyInstance;
let wuz: FakeServer;
const toUsers: { ids: number[]; event: string; payload: any }[] = [];
beforeAll(async () => {
  app = await makeApp({ PUBLIC_API_URL: 'http://api.test' });
  app.realtime.toUsers = (ids, event, payload) => { toUsers.push({ ids, event, payload }); };
});
afterAll(async () => { await app.close(); });
beforeEach(async () => { await resetDb(); wuz = await fakeWuzapi('ADM'); toUsers.length = 0; });
afterEach(async () => { await wuz.close(); });

const sends = () => wuz.calls.filter((c) => c.path === '/chat/send/text').map((c) => c.body.Body as string);

describe('Pix e despedida no atendimento', () => {
  it('envia a chave Pix com copia e cola e a despedida ao encerrar', async () => {
    const { adm, agent, hook } = await scenario(app, wuz);
    await hook(wuzMsg('A1', '5511911112222@s.whatsapp.net', 'Quanto fica?', false, 'Rita Souza'));
    const t = await prisma.ticket.findFirstOrThrow();
    expect(t.origin).toBe('RECEPTIVE');

    const key = (await app.inject({ method: 'POST', url: '/pix-keys', headers: bearer(adm.token), payload: { label: 'Principal', key: 'pix@padaria.test', holderName: 'Padaria da Rita', city: 'Sao Paulo' } })).json();
    expect((await app.inject({ method: 'POST', url: '/pix-keys', headers: bearer(agent.token), payload: { label: 'X', key: 'x@x.test', holderName: 'X Y', city: 'SP' } })).statusCode).toBe(403);
    const r = await app.inject({ method: 'POST', url: `/tickets/${t.id}/pix`, headers: bearer(agent.token), payload: { pixKeyId: key.id, amountCents: 4590 } });
    expect(r.statusCode).toBe(201);
    expect(sends()[0]).toContain('Chave: pix@padaria.test');
    expect(sends()[0]).toContain('R$ 45,90');
    expect(sends()[0]).toMatch(/000201.*540545\.90/);
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } })).status).toBe('OPEN'); // enviar assume o atendimento

    const fw = (await app.inject({ method: 'POST', url: '/farewells', headers: bearer(adm.token), payload: { title: 'Padrão', body: 'Obrigado, {{primeiro_nome}}! Volte sempre.', isDefault: true } })).json();
    await app.inject({ method: 'POST', url: '/farewells', headers: bearer(adm.token), payload: { title: 'Outra', body: 'Tchau', isDefault: true } });
    const list = (await app.inject({ method: 'GET', url: '/farewells', headers: bearer(agent.token) })).json();
    expect(list.filter((f: { isDefault: boolean }) => f.isDefault).map((f: { title: string }) => f.title)).toEqual(['Outra']);

    const close = await app.inject({ method: 'POST', url: `/tickets/${t.id}/close`, headers: bearer(agent.token), payload: { reason: 'Pago', farewellId: fw.id } });
    expect(close.statusCode).toBe(200);
    expect(sends().at(-1)).toBe('Obrigado, Rita! Volte sempre.');
  });
});

describe('ações em massa', () => {
  it('mostra quantos serão afetados e executa só para admin', async () => {
    const { adm, agent, hook, s } = await scenario(app, wuz);
    for (const [i, n] of ['5511911110001', '5511911110002', '5511911110003'].entries()) await hook(wuzMsg(`B${i}`, `${n}@s.whatsapp.net`, 'Oi'));
    const q = await prisma.queue.create({ data: { tenantId: s.acme.id, name: 'Suporte' } });
    const preview = await app.inject({ method: 'POST', url: '/tickets/bulk', headers: bearer(adm.token), payload: { filter: { status: 'PENDING' } } });
    expect(preview.json()).toEqual({ count: 3 });
    expect((await app.inject({ method: 'POST', url: '/tickets/bulk', headers: bearer(agent.token), payload: { filter: { status: 'PENDING' }, action: 'close' } })).statusCode).toBe(403);

    expect((await app.inject({ method: 'POST', url: '/tickets/bulk', headers: bearer(adm.token), payload: { filter: { status: 'PENDING' }, action: 'transfer_queue', queueId: q.id } })).json()).toEqual({ count: 3 });
    expect(await prisma.ticket.count({ where: { queueId: q.id } })).toBe(3);
    // "Parados há 5 horas": nenhum ainda
    expect((await app.inject({ method: 'POST', url: '/tickets/bulk', headers: bearer(adm.token), payload: { filter: { status: 'PENDING', idleHours: 5 } } })).json()).toEqual({ count: 0 });
    expect((await app.inject({ method: 'POST', url: '/tickets/bulk', headers: bearer(adm.token), payload: { filter: { status: 'PENDING', queueId: q.id }, action: 'close', reason: 'Limpeza' } })).json()).toEqual({ count: 3 });
    expect(await prisma.ticket.count({ where: { status: 'CLOSED', closeReason: 'Limpeza' } })).toBe(3);
    expect(sends()).toEqual([]); // encerrar em massa não manda mensagem aos clientes
  });
});

describe('chat interno', () => {
  it('conversa direta e em grupo, só entre participantes, com não lidas', async () => {
    const { adm, agent, s } = await scenario(app, wuz);
    const other = await login(app, 'admin@outra.test');
    const d = (await app.inject({ method: 'POST', url: '/internal-chat/direct', headers: bearer(adm.token), payload: { userId: s.agent.id } })).json();
    expect((await app.inject({ method: 'POST', url: '/internal-chat/direct', headers: bearer(agent.token), payload: { userId: s.admin.id } })).json().id).toBe(d.id);
    expect((await app.inject({ method: 'POST', url: '/internal-chat/direct', headers: bearer(adm.token), payload: { userId: s.otherAdmin.id } })).statusCode).toBe(400);

    await app.inject({ method: 'POST', url: `/internal-chat/rooms/${d.id}/messages`, headers: bearer(adm.token), payload: { body: 'Pode olhar o pedido 123?' } });
    expect(toUsers.at(-1)).toMatchObject({ event: 'internal:message', ids: expect.arrayContaining([s.admin.id, s.agent.id]) });
    const rooms = (await app.inject({ method: 'GET', url: '/internal-chat/rooms', headers: bearer(agent.token) })).json();
    expect(rooms[0]).toMatchObject({ name: s.admin.name, unread: 1, last: { body: 'Pode olhar o pedido 123?', mine: false } });
    expect((await app.inject({ method: 'GET', url: '/internal-chat/unread', headers: bearer(agent.token) })).json()).toEqual({ total: 1 });
    await app.inject({ method: 'POST', url: `/internal-chat/rooms/${d.id}/read`, headers: bearer(agent.token) });
    expect((await app.inject({ method: 'GET', url: '/internal-chat/unread', headers: bearer(agent.token) })).json()).toEqual({ total: 0 });
    // Quem não participa não lê
    expect((await app.inject({ method: 'GET', url: `/internal-chat/rooms/${d.id}/messages`, headers: bearer(other.token) })).statusCode).toBe(404);

    const g = await app.inject({ method: 'POST', url: '/internal-chat/groups', headers: bearer(adm.token), payload: { name: 'Equipe', userIds: [s.agent.id] } });
    expect(g.statusCode).toBe(201);
    expect((await app.inject({ method: 'GET', url: '/internal-chat/rooms', headers: bearer(agent.token) })).json().map((r: { name: string }) => r.name)).toContain('Equipe');
  });
});

describe('painel com origem e canais', () => {
  it('separa ativo e receptivo e agrupa por canal, tipo e fila', async () => {
    const { adm, hook, conn } = await scenario(app, wuz);
    await hook(wuzMsg('C1', '5511911112222@s.whatsapp.net', 'Oi', false));
    await hook(wuzMsg('C2', '5511933334444@s.whatsapp.net', 'Olá, tudo bem? Aqui é da loja', true));
    const d = (await app.inject({ method: 'GET', url: `/dashboard?days=7&connectionId=${conn.id}`, headers: bearer(adm.token) })).json();
    expect(d.kpis).toMatchObject({ total: 2, ativo: 1, receptivo: 1, novosContatos: 2, mensagensGuardadas: 2 });
    expect(d.byConnection).toEqual([{ nome: 'Vendas', total: 2 }]);
    expect(d.byType).toEqual([{ nome: 'WhatsApp (WuzAPI)', total: 2 }]);
    expect(d.byQueue).toEqual([{ nome: 'Sem fila', total: 2 }]);
    const none = (await app.inject({ method: 'GET', url: `/dashboard?days=7&connectionId=${conn.id + 99}`, headers: bearer(adm.token) })).json();
    expect(none.kpis.total).toBe(0);
  });
});
