import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { bearer, login, makeApp, resetDb, seedBasics } from './helpers.js';
import { fakeWuzapi, type FakeServer } from './fakes.js';
import { prisma } from '../src/db.js';

let app: FastifyInstance;
let wuz: FakeServer;
const emitted: { tenantId: number; event: string; payload: any }[] = [];

beforeAll(async () => {
  app = await makeApp({ PUBLIC_API_URL: 'http://api.test' });
  app.realtime.toTenant = (tenantId, event, payload) => { emitted.push({ tenantId, event, payload }); };
});
afterAll(async () => { await app.close(); });
beforeEach(async () => { await resetDb(); emitted.length = 0; wuz = await fakeWuzapi('ADM'); });
afterEach(async () => { await wuz.close(); });

async function setup() {
  const s = await seedBasics();
  await prisma.plan.update({ where: { id: s.plan.id }, data: { maxUsers: 10 } });
  const sup = await login(app, 'super@whabixx.test');
  await app.inject({ method: 'PUT', url: '/system/providers/WUZAPI', headers: bearer(sup.token), payload: { url: wuz.url, token: 'ADM', enabled: true } });
  const adm = await login(app, 'admin@acme.test');
  const agent = await login(app, 'agente@acme.test');
  const conn = (await app.inject({ method: 'POST', url: '/connections', headers: bearer(adm.token), payload: { name: 'Vendas', provider: 'WUZAPI' } })).json();
  // Simula o celular já conectado (o status real chega pelos webhooks do motor).
  await prisma.connection.update({ where: { id: conn.id }, data: { status: 'CONNECTED' } });
  const { webhookSecret } = await prisma.connection.findUniqueOrThrow({ where: { id: conn.id } });
  const hook = (body: unknown) => app.inject({ method: 'POST', url: `/webhooks/WUZAPI/${conn.id}/${webhookSecret}`, payload: body });
  return { s, adm, agent, conn, hook };
}

const wuzMsg = (id: string, chat: string, text: string, fromMe = false, name = 'Maria') => ({
  type: 'Message',
  event: { Info: { ID: id, Chat: chat, IsFromMe: fromMe, PushName: name, Timestamp: new Date().toISOString() }, Message: { conversation: text } },
});

describe('entrada de mensagens', () => {
  it('mensagem nova cria contato, ticket aguardando e mensagem, e avisa em tempo real', async () => {
    const { hook, s } = await setup();
    await hook(wuzMsg('M1', '5511999990000@s.whatsapp.net', 'Oi, quero um orçamento'));
    const contact = await prisma.contact.findFirstOrThrow();
    expect(contact).toMatchObject({ tenantId: s.acme.id, number: '5511999990000', name: 'Maria' });
    const ticket = await prisma.ticket.findFirstOrThrow({ include: { messages: true } });
    expect(ticket).toMatchObject({ status: 'PENDING', unreadCount: 1, lastMessage: 'Oi, quero um orçamento' });
    expect(ticket.messages).toHaveLength(1);
    expect(emitted.map((e) => e.event)).toEqual(expect.arrayContaining(['message:new', 'ticket:update']));
    expect(emitted.every((e) => e.tenantId === s.acme.id)).toBe(true);
  });

  it('segunda mensagem vai para o mesmo ticket; aviso repetido não duplica', async () => {
    const { hook } = await setup();
    await hook(wuzMsg('M1', '5511999990000@s.whatsapp.net', 'Oi'));
    await hook(wuzMsg('M2', '5511999990000@s.whatsapp.net', 'Tudo bem?'));
    await hook(wuzMsg('M2', '5511999990000@s.whatsapp.net', 'Tudo bem?'));
    expect(await prisma.ticket.count()).toBe(1);
    expect(await prisma.message.count()).toBe(2);
    expect((await prisma.ticket.findFirstOrThrow()).unreadCount).toBe(2);
  });

  it('ignora grupos e status', async () => {
    const { hook } = await setup();
    await hook(wuzMsg('G1', '120363000000000000@g.us', 'grupo'));
    await hook(wuzMsg('S1', 'status@broadcast', 'status'));
    expect(await prisma.message.count()).toBe(0);
  });

  it('depois de encerrado, nova mensagem abre outro ticket', async () => {
    const { hook } = await setup();
    await hook(wuzMsg('M1', '5511999990000@s.whatsapp.net', 'Oi'));
    await prisma.ticket.updateMany({ data: { status: 'CLOSED', closedAt: new Date() } });
    await hook(wuzMsg('M2', '5511999990000@s.whatsapp.net', 'Voltei'));
    expect(await prisma.ticket.count()).toBe(2);
  });
});

describe('tickets', () => {
  it('atendente aceita, responde (envia pelo motor) e encerra', async () => {
    const { hook, agent, s } = await setup();
    await hook(wuzMsg('M1', '5511999990000@s.whatsapp.net', 'Oi'));
    const t = (await prisma.ticket.findFirstOrThrow());
    const acc = await app.inject({ method: 'POST', url: `/tickets/${t.id}/accept`, headers: bearer(agent.token) });
    expect(acc.json()).toMatchObject({ status: 'OPEN', userId: s.agent.id });
    const send = await app.inject({ method: 'POST', url: `/tickets/${t.id}/messages`, headers: bearer(agent.token), payload: { body: 'Olá! Como posso ajudar?' } });
    expect(send.statusCode).toBe(201);
    expect(send.json()).toMatchObject({ fromMe: true, body: 'Olá! Como posso ajudar?', externalId: 'MSGWUZ1' });
    expect(wuz.calls.at(-1)).toMatchObject({ path: '/chat/send/text', body: { Phone: '5511999990000', Body: 'Olá! Como posso ajudar?' } });
    // eco do próprio envio vindo do motor não duplica
    await hook(wuzMsg('MSGWUZ1', '5511999990000@s.whatsapp.net', 'Olá! Como posso ajudar?', true));
    expect(await prisma.message.count()).toBe(2);
    const close = await app.inject({ method: 'POST', url: `/tickets/${t.id}/close`, headers: bearer(agent.token), payload: { reason: 'Resolvido' } });
    expect(close.json()).toMatchObject({ status: 'CLOSED', closeReason: 'Resolvido' });
  });

  it('conexão desconectada: avisa na hora, sem chamar o motor nem gravar mensagem', async () => {
    const { hook, agent, conn } = await setup();
    await hook(wuzMsg('M1', '5511999990000@s.whatsapp.net', 'Oi'));
    await prisma.connection.update({ where: { id: conn.id }, data: { status: 'DISCONNECTED' } });
    const t = await prisma.ticket.findFirstOrThrow();
    const before = wuz.calls.length;
    const r = await app.inject({ method: 'POST', url: `/tickets/${t.id}/messages`, headers: bearer(agent.token), payload: { body: 'Oi!' } });
    expect(r.statusCode).toBe(400);
    expect(r.json()).toMatchObject({ code: 'CONNECTION_OFFLINE' });
    expect(r.json().message).toContain('Vendas');
    expect(wuz.calls.length).toBe(before);
    expect(await prisma.message.count()).toBe(1);
  });

  it('responder um ticket aguardando já assume o atendimento', async () => {
    const { hook, agent, s } = await setup();
    await hook(wuzMsg('M1', '5511999990000@s.whatsapp.net', 'Oi'));
    const t = await prisma.ticket.findFirstOrThrow();
    await app.inject({ method: 'POST', url: `/tickets/${t.id}/messages`, headers: bearer(agent.token), payload: { body: 'Oi!' } });
    expect(await prisma.ticket.findFirstOrThrow()).toMatchObject({ status: 'OPEN', userId: s.agent.id, unreadCount: 0 });
  });

  it('atendente não responde ticket de outro atendente; admin pode', async () => {
    const { hook, agent, adm, s } = await setup();
    await hook(wuzMsg('M1', '5511999990000@s.whatsapp.net', 'Oi'));
    const t = await prisma.ticket.findFirstOrThrow();
    await prisma.ticket.update({ where: { id: t.id }, data: { status: 'OPEN', userId: s.admin.id } });
    expect((await app.inject({ method: 'POST', url: `/tickets/${t.id}/messages`, headers: bearer(agent.token), payload: { body: 'x' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: `/tickets/${t.id}/messages`, headers: bearer(adm.token), payload: { body: 'x' } })).statusCode).toBe(201);
  });

  it('lista por status com contato, e só da própria empresa', async () => {
    const { hook, agent } = await setup();
    await hook(wuzMsg('M1', '5511999990000@s.whatsapp.net', 'Oi'));
    const r = await app.inject({ method: 'GET', url: '/tickets?status=PENDING', headers: bearer(agent.token) });
    expect(r.json()).toHaveLength(1);
    expect(r.json()[0].contact).toMatchObject({ number: '5511999990000' });
    const other = await login(app, 'admin@outra.test');
    expect((await app.inject({ method: 'GET', url: '/tickets?status=PENDING', headers: bearer(other.token) })).json()).toEqual([]);
  });

  it('atendente só vê aguardando das filas dele (ou sem fila) e os que são dele', async () => {
    const { hook, agent, adm } = await setup();
    await hook(wuzMsg('M1', '5511999990000@s.whatsapp.net', 'Oi'));
    await hook(wuzMsg('M2', '5511888880000@s.whatsapp.net', 'Olá', false, 'João'));
    const q = (await app.inject({ method: 'POST', url: '/queues', headers: bearer(adm.token), payload: { name: 'Financeiro' } })).json();
    const [t1] = await prisma.ticket.findMany({ orderBy: { id: 'asc' } });
    await prisma.ticket.update({ where: { id: t1.id }, data: { queueId: q.id } });
    const list = (await app.inject({ method: 'GET', url: '/tickets?status=PENDING', headers: bearer(agent.token) })).json();
    expect(list.map((t: any) => t.contact.name)).toEqual(['João']);
    await app.inject({ method: 'PUT', url: `/queues/${q.id}/users`, headers: bearer(adm.token), payload: { userIds: [ (await prisma.user.findUniqueOrThrow({ where: { email: 'agente@acme.test' } })).id ] } });
    const list2 = (await app.inject({ method: 'GET', url: '/tickets?status=PENDING', headers: bearer(agent.token) })).json();
    expect(list2).toHaveLength(2);
  });

  it('mensagens do ticket em ordem e marcar como lido', async () => {
    const { hook, agent } = await setup();
    await hook(wuzMsg('M1', '5511999990000@s.whatsapp.net', 'primeira'));
    await hook(wuzMsg('M2', '5511999990000@s.whatsapp.net', 'segunda'));
    const t = await prisma.ticket.findFirstOrThrow();
    const msgs = (await app.inject({ method: 'GET', url: `/tickets/${t.id}/messages`, headers: bearer(agent.token) })).json();
    expect(msgs.map((m: any) => m.body)).toEqual(['primeira', 'segunda']);
    await app.inject({ method: 'POST', url: `/tickets/${t.id}/read`, headers: bearer(agent.token) });
    expect((await prisma.ticket.findFirstOrThrow()).unreadCount).toBe(0);
  });

  it('transferir para fila volta para aguardando; para usuário fica com ele', async () => {
    const { hook, agent, adm, s } = await setup();
    await hook(wuzMsg('M1', '5511999990000@s.whatsapp.net', 'Oi'));
    const t = await prisma.ticket.findFirstOrThrow();
    await app.inject({ method: 'POST', url: `/tickets/${t.id}/accept`, headers: bearer(agent.token) });
    const q = (await app.inject({ method: 'POST', url: '/queues', headers: bearer(adm.token), payload: { name: 'Suporte' } })).json();
    const r1 = await app.inject({ method: 'POST', url: `/tickets/${t.id}/transfer`, headers: bearer(agent.token), payload: { queueId: q.id } });
    expect(r1.json()).toMatchObject({ status: 'PENDING', userId: null, queueId: q.id });
    const r2 = await app.inject({ method: 'POST', url: `/tickets/${t.id}/transfer`, headers: bearer(adm.token), payload: { userId: s.admin.id } });
    expect(r2.json()).toMatchObject({ status: 'OPEN', userId: s.admin.id });
  });
});

describe('contatos, filas e respostas rápidas', () => {
  it('cria contato e inicia conversa pela conexão padrão', async () => {
    const { agent, conn } = await setup();
    const c = await app.inject({ method: 'POST', url: '/contacts', headers: bearer(agent.token), payload: { name: 'Carla', number: '5511977770000' } });
    expect(c.statusCode).toBe(201);
    const dup = await app.inject({ method: 'POST', url: '/contacts', headers: bearer(agent.token), payload: { name: 'Carla 2', number: '5511977770000' } });
    expect(dup.statusCode).toBe(409);
    const t = await app.inject({ method: 'POST', url: `/contacts/${c.json().id}/start`, headers: bearer(agent.token) });
    expect(t.json()).toMatchObject({ status: 'OPEN', connectionId: conn.id });
    const again = await app.inject({ method: 'POST', url: `/contacts/${c.json().id}/start`, headers: bearer(agent.token) });
    expect(again.json().id).toBe(t.json().id);
  });

  it('busca contato por nome ou número', async () => {
    const { agent } = await setup();
    await app.inject({ method: 'POST', url: '/contacts', headers: bearer(agent.token), payload: { name: 'Carla Dias', number: '5511977770000' } });
    await app.inject({ method: 'POST', url: '/contacts', headers: bearer(agent.token), payload: { name: 'Pedro', number: '5521911110000' } });
    expect((await app.inject({ method: 'GET', url: '/contacts?search=carla', headers: bearer(agent.token) })).json().items).toHaveLength(1);
    expect((await app.inject({ method: 'GET', url: '/contacts?search=5521', headers: bearer(agent.token) })).json().items[0].name).toBe('Pedro');
  });

  it('respostas rápidas: supervisor+ cria, todos listam', async () => {
    const { agent, adm } = await setup();
    expect((await app.inject({ method: 'POST', url: '/quick-replies', headers: bearer(agent.token), payload: { shortcut: 'oi', message: 'Olá!' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/quick-replies', headers: bearer(adm.token), payload: { shortcut: 'oi', message: 'Olá! Em que posso ajudar?' } })).statusCode).toBe(201);
    expect((await app.inject({ method: 'GET', url: '/quick-replies', headers: bearer(agent.token) })).json()[0]).toMatchObject({ shortcut: 'oi' });
  });

  it('filas: admin cria, renomeia e remove; nome repetido é recusado', async () => {
    const { adm } = await setup();
    const q = (await app.inject({ method: 'POST', url: '/queues', headers: bearer(adm.token), payload: { name: 'Vendas', color: '#16a389' } })).json();
    expect((await app.inject({ method: 'POST', url: '/queues', headers: bearer(adm.token), payload: { name: 'Vendas' } })).statusCode).toBe(409);
    expect((await app.inject({ method: 'PUT', url: `/queues/${q.id}`, headers: bearer(adm.token), payload: { name: 'Comercial' } })).json().name).toBe('Comercial');
    expect((await app.inject({ method: 'DELETE', url: `/queues/${q.id}`, headers: bearer(adm.token) })).statusCode).toBe(204);
  });
});
