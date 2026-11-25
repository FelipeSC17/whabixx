import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { bearer, login, makeApp, resetDb } from './helpers.js';
import { fakeWuzapi, type FakeServer } from './fakes.js';
import { scenario, wuzMsg } from './scenario.js';
import { prisma } from '../src/db.js';
import { isWithinBusinessHours } from '../src/services/automation.js';

let app: FastifyInstance;
let wuz: FakeServer;
let online: number[] = [];
beforeAll(async () => {
  app = await makeApp({ PUBLIC_API_URL: 'http://api.test' });
  app.realtime.onlineUsers = () => online;
});
afterAll(async () => { await app.close(); });
beforeEach(async () => { await resetDb(); online = []; wuz = await fakeWuzapi('ADM'); });
afterEach(async () => { await wuz.close(); });

const sends = () => wuz.calls.filter((c) => c.path === '/chat/send/text').map((c) => c.body.Body as string);
const MARIA = '5511999990000@s.whatsapp.net';

/** Fluxo: boas-vindas -> menu (1 Vendas / 2 Suporte / 3 Encerrar). */
async function flowSetup() {
  const sc = await scenario(app, wuz);
  const vendas = (await app.inject({ method: 'POST', url: '/queues', headers: bearer(sc.adm.token), payload: { name: 'Vendas' } })).json();
  const suporte = (await app.inject({ method: 'POST', url: '/queues', headers: bearer(sc.adm.token), payload: { name: 'Suporte' } })).json();
  const flow = {
    name: 'Atendimento inicial',
    startNodeId: 'oi',
    nodes: [
      { id: 'oi', type: 'message', text: 'Olá! Bem-vindo à Acme.', next: 'menu' },
      {
        id: 'menu', type: 'menu', text: 'Como podemos ajudar?',
        options: [
          { key: '1', label: 'Vendas', next: 'tv' },
          { key: '2', label: 'Suporte', next: 'ts' },
          { key: '3', label: 'Encerrar', next: 'fim' },
        ],
      },
      { id: 'tv', type: 'transfer', text: 'Vou te passar para o time de vendas.', queueId: vendas.id },
      { id: 'ts', type: 'transfer', queueId: suporte.id },
      { id: 'fim', type: 'close', text: 'Até logo!' },
    ],
  };
  const r = await app.inject({ method: 'POST', url: '/chat-flows', headers: bearer(sc.adm.token), payload: flow });
  expect(r.statusCode).toBe(201);
  await app.inject({ method: 'PUT', url: `/connections/${sc.conn.id}`, headers: bearer(sc.adm.token), payload: { chatFlowId: r.json().id } });
  return { ...sc, vendas, suporte, flowId: r.json().id };
}

describe('chatbot', () => {
  it('cliente novo recebe boas-vindas e menu; escolhe opção e é transferido para a fila', async () => {
    const { hook, vendas } = await flowSetup();
    await hook(wuzMsg('M1', MARIA, 'Oi'));
    expect(sends()).toEqual(['Olá! Bem-vindo à Acme.', expect.stringMatching(/Como podemos ajudar\?[\s\S]*1 - Vendas[\s\S]*2 - Suporte/)]);
    let t = await prisma.ticket.findFirstOrThrow();
    expect(t).toMatchObject({ botNodeId: 'menu', status: 'PENDING' });
    await hook(wuzMsg('M2', MARIA, '1'));
    expect(sends().at(-1)).toBe('Vou te passar para o time de vendas.');
    t = await prisma.ticket.findFirstOrThrow();
    expect(t).toMatchObject({ queueId: vendas.id, botFlowId: null, botNodeId: null, status: 'PENDING' });
  });

  it('aceita o nome da opção em vez do número (sem acento/maiúscula importar)', async () => {
    const { hook, suporte } = await flowSetup();
    await hook(wuzMsg('M1', MARIA, 'Oi'));
    await hook(wuzMsg('M2', MARIA, ' SUPORTE '));
    expect((await prisma.ticket.findFirstOrThrow()).queueId).toBe(suporte.id);
  });

  it('opção inválida repete o menu; na 3ª vez passa para um humano', async () => {
    const { hook } = await flowSetup();
    await hook(wuzMsg('M1', MARIA, 'Oi'));
    await hook(wuzMsg('M2', MARIA, 'quero falar com alguém'));
    expect(sends().at(-1)).toMatch(/Opção inválida[\s\S]*1 - Vendas/);
    await hook(wuzMsg('M3', MARIA, 'hã?'));
    await hook(wuzMsg('M4', MARIA, 'nada'));
    const t = await prisma.ticket.findFirstOrThrow();
    expect(t).toMatchObject({ botFlowId: null, status: 'PENDING', queueId: null });
    expect(sends().at(-1)).toMatch(/atendente/i);
  });

  it('opção de encerrar fecha o atendimento', async () => {
    const { hook } = await flowSetup();
    await hook(wuzMsg('M1', MARIA, 'Oi'));
    await hook(wuzMsg('M2', MARIA, '3'));
    expect(sends().at(-1)).toBe('Até logo!');
    expect((await prisma.ticket.findFirstOrThrow()).status).toBe('CLOSED');
  });

  it('atendente que assume desliga o bot', async () => {
    const { hook, agent } = await flowSetup();
    await hook(wuzMsg('M1', MARIA, 'Oi'));
    const t = await prisma.ticket.findFirstOrThrow();
    await app.inject({ method: 'POST', url: `/tickets/${t.id}/accept`, headers: bearer(agent.token) });
    const before = sends().length;
    await hook(wuzMsg('M2', MARIA, '1'));
    expect(sends().length).toBe(before);
    expect((await prisma.ticket.findFirstOrThrow()).botFlowId).toBeNull();
  });

  it('se o motor falhar ao enviar, o bot sai e a conversa fica para um humano', async () => {
    const { hook } = await flowSetup();
    wuz.state.failSend = true;
    await hook(wuzMsg('M1', MARIA, 'Oi'));
    const t = await prisma.ticket.findFirstOrThrow();
    expect(t).toMatchObject({ status: 'PENDING', botFlowId: null, botNodeId: null });
  });

  it('conexão sem chatbot não responde nada automaticamente', async () => {
    const { hook } = await scenario(app, wuz);
    await hook(wuzMsg('M1', MARIA, 'Oi'));
    expect(sends()).toEqual([]);
  });

  it('valida o fluxo: destino inexistente e opções repetidas', async () => {
    const { adm } = await scenario(app, wuz);
    const bad1 = await app.inject({ method: 'POST', url: '/chat-flows', headers: bearer(adm.token), payload: { name: 'X', startNodeId: 'a', nodes: [{ id: 'a', type: 'message', text: 'oi', next: 'nao-existe' }] } });
    expect(bad1.statusCode).toBe(400);
    expect(bad1.json().message).toMatch(/nao-existe/);
    const bad2 = await app.inject({
      method: 'POST', url: '/chat-flows', headers: bearer(adm.token),
      payload: { name: 'Y', startNodeId: 'm', nodes: [{ id: 'm', type: 'menu', text: '?', options: [{ key: '1', label: 'A', next: 'm' }, { key: '1', label: 'B', next: 'm' }] }] },
    });
    expect(bad2.statusCode).toBe(400);
  });

  it('fluxos e conexões só da própria empresa', async () => {
    const { flowId, conn } = await flowSetup();
    const other = await login(app, 'admin@outra.test');
    expect((await app.inject({ method: 'GET', url: `/chat-flows/${flowId}`, headers: bearer(other.token) })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/chat-flows', headers: bearer(other.token) })).json()).toEqual([]);
    const otherFlow = (await app.inject({ method: 'POST', url: '/chat-flows', headers: bearer(other.token), payload: { name: 'Z', startNodeId: 'a', nodes: [{ id: 'a', type: 'close' }] } })).json();
    const { adm } = { adm: await login(app, 'admin@acme.test') };
    const r = await app.inject({ method: 'PUT', url: `/connections/${conn.id}`, headers: bearer(adm.token), payload: { chatFlowId: otherFlow.id } });
    expect(r.statusCode).toBe(404);
  });
});

describe('horário de atendimento', () => {
  const allDay = { mon: [['00:00', '23:59']], tue: [['00:00', '23:59']], wed: [['00:00', '23:59']], thu: [['00:00', '23:59']], fri: [['00:00', '23:59']], sat: [['00:00', '23:59']], sun: [['00:00', '23:59']] };
  const never = { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] };

  it('fora do horário: manda o aviso uma vez e não inicia o bot', async () => {
    const { hook, adm } = await flowSetup();
    await app.inject({ method: 'PUT', url: '/tenant-settings', headers: bearer(adm.token), payload: { businessHours: { enabled: true, timezone: 'America/Sao_Paulo', week: never, message: 'Estamos fechados agora.' } } });
    await hook(wuzMsg('M1', MARIA, 'Oi'));
    await hook(wuzMsg('M2', MARIA, 'Alguém?'));
    expect(sends()).toEqual(['Estamos fechados agora.']);
    expect((await prisma.ticket.findFirstOrThrow()).botFlowId).toBeNull();
  });

  it('dentro do horário: bot normal', async () => {
    const { hook, adm } = await flowSetup();
    await app.inject({ method: 'PUT', url: '/tenant-settings', headers: bearer(adm.token), payload: { businessHours: { enabled: true, timezone: 'America/Sao_Paulo', week: allDay, message: 'Fechado' } } });
    await hook(wuzMsg('M1', MARIA, 'Oi'));
    expect(sends()[0]).toBe('Olá! Bem-vindo à Acme.');
  });

  it('cálculo do horário respeita fuso e dia da semana', () => {
    const bh = { enabled: true, timezone: 'America/Sao_Paulo', week: { ...never, wed: [['08:00', '18:00']] }, message: '' };
    // 25/11/2026 é quarta. 10:00 em São Paulo = 13:00 UTC.
    expect(isWithinBusinessHours(bh, new Date('2026-11-25T13:00:00Z'))).toBe(true);
    expect(isWithinBusinessHours(bh, new Date('2026-11-25T22:30:00Z'))).toBe(false); // 19:30 SP
    expect(isWithinBusinessHours(bh, new Date('2026-11-26T13:00:00Z'))).toBe(false); // quinta
    expect(isWithinBusinessHours({ ...bh, enabled: false }, new Date('2026-11-26T13:00:00Z'))).toBe(true);
  });
});

describe('distribuição automática', () => {
  it('menos ocupado: entrega ao atendente online da fila com menos conversas', async () => {
    const { hook, adm, vendas, s } = await flowSetup();
    const ana = (await app.inject({ method: 'POST', url: '/users', headers: bearer(adm.token), payload: { name: 'Ana', email: 'ana@acme.test', password: 'Senha#123', role: 'AGENT' } })).json();
    await app.inject({ method: 'PUT', url: `/queues/${vendas.id}/users`, headers: bearer(adm.token), payload: { userIds: [s.agent.id, ana.id] } });
    await app.inject({ method: 'PUT', url: '/tenant-settings', headers: bearer(adm.token), payload: { autoAssign: 'least_busy' } });
    // o "agente" já tem uma conversa aberta
    const c = await prisma.contact.create({ data: { tenantId: s.acme.id, name: 'X', number: '5511000000001' } });
    await prisma.ticket.create({ data: { tenantId: s.acme.id, contactId: c.id, status: 'OPEN', userId: s.agent.id } });
    online = [s.agent.id, ana.id];
    await hook(wuzMsg('M1', MARIA, 'Oi'));
    await hook(wuzMsg('M2', MARIA, '1'));
    const t = await prisma.ticket.findFirstOrThrow({ where: { contact: { number: '5511999990000' } } });
    expect(t).toMatchObject({ status: 'OPEN', userId: ana.id, queueId: vendas.id });
  });

  it('ninguém online: fica aguardando', async () => {
    const { hook, adm, vendas, s } = await flowSetup();
    await app.inject({ method: 'PUT', url: `/queues/${vendas.id}/users`, headers: bearer(adm.token), payload: { userIds: [s.agent.id] } });
    await app.inject({ method: 'PUT', url: '/tenant-settings', headers: bearer(adm.token), payload: { autoAssign: 'least_busy' } });
    await hook(wuzMsg('M1', MARIA, 'Oi'));
    await hook(wuzMsg('M2', MARIA, '1'));
    expect(await prisma.ticket.findFirstOrThrow()).toMatchObject({ status: 'PENDING', userId: null });
  });

  it('sem bot: conversa nova já é distribuída (rodízio entre online, sem fila = todos)', async () => {
    const { hook, adm, s } = await scenario(app, wuz);
    await app.inject({ method: 'PUT', url: '/tenant-settings', headers: bearer(adm.token), payload: { autoAssign: 'round_robin' } });
    online = [s.agent.id, s.admin.id];
    await hook(wuzMsg('M1', MARIA, 'Oi'));
    await hook(wuzMsg('N1', '5511888880000@s.whatsapp.net', 'Olá', false, 'João'));
    const owners = (await prisma.ticket.findMany({ orderBy: { id: 'asc' } })).map((t) => t.userId);
    expect(new Set(owners)).toEqual(new Set([s.agent.id, s.admin.id]));
  });
});
