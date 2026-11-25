import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { bearer, login, makeApp, resetDb } from './helpers.js';
import { fakeWuzapi, type FakeServer } from './fakes.js';
import { scenario, wuzMsg } from './scenario.js';
import { prisma } from '../src/db.js';

let app: FastifyInstance;
let wuz: FakeServer;
beforeAll(async () => { app = await makeApp({ PUBLIC_API_URL: 'http://api.test' }); });
afterAll(async () => { await app.close(); });
beforeEach(async () => { await resetDb(); wuz = await fakeWuzapi('ADM'); });
afterEach(async () => { await wuz.close(); });

const sends = () => wuz.calls.filter((c) => c.path === '/chat/send/text').map((c) => c.body.Body as string);

describe('etiquetas', () => {
  it('supervisor+ cria etiquetas; qualquer um marca contatos; aparece no ticket; filtra por etiqueta', async () => {
    const { adm, agent, hook } = await scenario(app, wuz);
    expect((await app.inject({ method: 'POST', url: '/tags', headers: bearer(agent.token), payload: { name: 'VIP' } })).statusCode).toBe(403);
    const vip = (await app.inject({ method: 'POST', url: '/tags', headers: bearer(adm.token), payload: { name: 'VIP', color: '#e3a008' } })).json();
    await hook(wuzMsg('M1', '5511999990000@s.whatsapp.net', 'Oi'));
    await hook(wuzMsg('M2', '5511888880000@s.whatsapp.net', 'Olá', false, 'João'));
    const maria = await prisma.contact.findFirstOrThrow({ where: { name: 'Maria' } });
    const set = await app.inject({ method: 'PUT', url: `/contacts/${maria.id}/tags`, headers: bearer(agent.token), payload: { tagIds: [vip.id] } });
    expect(set.json().tags).toEqual([expect.objectContaining({ name: 'VIP' })]);
    const list = (await app.inject({ method: 'GET', url: '/tickets?status=PENDING', headers: bearer(agent.token) })).json();
    expect(list.find((t: any) => t.contact.name === 'Maria').contact.tags[0].name).toBe('VIP');
    const filtered = (await app.inject({ method: 'GET', url: `/tickets?status=PENDING&tagId=${vip.id}`, headers: bearer(agent.token) })).json();
    expect(filtered.map((t: any) => t.contact.name)).toEqual(['Maria']);
  });

  it('não aceita etiqueta de outra empresa', async () => {
    const { adm, hook } = await scenario(app, wuz);
    await hook(wuzMsg('M1', '5511999990000@s.whatsapp.net', 'Oi'));
    const other = await login(app, 'admin@outra.test');
    const foreign = (await app.inject({ method: 'POST', url: '/tags', headers: bearer(other.token), payload: { name: 'X' } })).json();
    const c = await prisma.contact.findFirstOrThrow();
    const r = await app.inject({ method: 'PUT', url: `/contacts/${c.id}/tags`, headers: bearer(adm.token), payload: { tagIds: [foreign.id] } });
    expect(r.json().tags).toEqual([]);
  });
});

describe('motivos de encerramento', () => {
  it('admin cadastra; lista ativos para o atendente; encerrar exige motivo quando a empresa pede', async () => {
    const { adm, agent, hook } = await scenario(app, wuz);
    await app.inject({ method: 'POST', url: '/closing-reasons', headers: bearer(adm.token), payload: { name: 'Venda realizada' } });
    const off = (await app.inject({ method: 'POST', url: '/closing-reasons', headers: bearer(adm.token), payload: { name: 'Antigo' } })).json();
    await app.inject({ method: 'PUT', url: `/closing-reasons/${off.id}`, headers: bearer(adm.token), payload: { isActive: false } });
    const active = (await app.inject({ method: 'GET', url: '/closing-reasons?active=true', headers: bearer(agent.token) })).json();
    expect(active.map((r: any) => r.name)).toEqual(['Venda realizada']);

    await app.inject({ method: 'PUT', url: '/tenant-settings', headers: bearer(adm.token), payload: { requireCloseReason: true } });
    await hook(wuzMsg('M1', '5511999990000@s.whatsapp.net', 'Oi'));
    const t = await prisma.ticket.findFirstOrThrow();
    const noReason = await app.inject({ method: 'POST', url: `/tickets/${t.id}/close`, headers: bearer(agent.token), payload: {} });
    expect(noReason.statusCode).toBe(400);
    expect(noReason.json().code).toBe('CLOSE_REASON_REQUIRED');
    const ok = await app.inject({ method: 'POST', url: `/tickets/${t.id}/close`, headers: bearer(agent.token), payload: { reason: 'Venda realizada' } });
    expect(ok.json()).toMatchObject({ status: 'CLOSED', closeReason: 'Venda realizada' });
  });
});

describe('equipes', () => {
  it('admin cria equipe com membros da própria empresa', async () => {
    const { adm, s } = await scenario(app, wuz);
    const team = (await app.inject({ method: 'POST', url: '/teams', headers: bearer(adm.token), payload: { name: 'Manhã' } })).json();
    const r = await app.inject({ method: 'PUT', url: `/teams/${team.id}/users`, headers: bearer(adm.token), payload: { userIds: [s.agent.id, s.otherAdmin.id] } });
    expect(r.json().users.map((u: any) => u.id)).toEqual([s.agent.id]);
    expect((await app.inject({ method: 'POST', url: '/teams', headers: bearer(adm.token), payload: { name: 'Manhã' } })).statusCode).toBe(409);
  });
});

describe('avaliação do atendimento', () => {
  async function enableRating(token: string) {
    await app.inject({ method: 'PUT', url: '/tenant-settings', headers: bearer(token), payload: { ratingEnabled: true } });
  }

  it('ao encerrar, envia o pedido de nota; a resposta 1–5 vira avaliação do atendente e não abre ticket novo', async () => {
    const { adm, agent, hook, s } = await scenario(app, wuz);
    await enableRating(adm.token);
    await hook(wuzMsg('M1', '5511999990000@s.whatsapp.net', 'Oi'));
    const t = await prisma.ticket.findFirstOrThrow();
    await app.inject({ method: 'POST', url: `/tickets/${t.id}/accept`, headers: bearer(agent.token) });
    await app.inject({ method: 'POST', url: `/tickets/${t.id}/close`, headers: bearer(agent.token), payload: {} });
    expect(sends().at(-1)).toMatch(/de 1 a 5/);
    await hook(wuzMsg('M2', '5511999990000@s.whatsapp.net', ' 5 '));
    expect(await prisma.ticket.count()).toBe(1);
    const rating = await prisma.rating.findFirstOrThrow();
    expect(rating).toMatchObject({ ticketId: t.id, userId: s.agent.id, score: 5 });
    expect(sends().at(-1)).toMatch(/[Oo]brigad/);
    // segunda resposta já não conta e abre atendimento normal
    await hook(wuzMsg('M3', '5511999990000@s.whatsapp.net', '4'));
    expect(await prisma.rating.count()).toBe(1);
    expect(await prisma.ticket.count()).toBe(2);
  });

  it('resposta que não é nota abre atendimento novo normalmente', async () => {
    const { adm, agent, hook } = await scenario(app, wuz);
    await enableRating(adm.token);
    await hook(wuzMsg('M1', '5511999990000@s.whatsapp.net', 'Oi'));
    const t = await prisma.ticket.findFirstOrThrow();
    await app.inject({ method: 'POST', url: `/tickets/${t.id}/close`, headers: bearer(agent.token), payload: {} });
    await hook(wuzMsg('M2', '5511999990000@s.whatsapp.net', 'Esqueci de perguntar uma coisa'));
    expect(await prisma.rating.count()).toBe(0);
    expect(await prisma.ticket.count()).toBe(2);
  });

  it('desligada: não envia pedido de nota', async () => {
    const { agent, hook } = await scenario(app, wuz);
    await hook(wuzMsg('M1', '5511999990000@s.whatsapp.net', 'Oi'));
    const t = await prisma.ticket.findFirstOrThrow();
    await app.inject({ method: 'POST', url: `/tickets/${t.id}/close`, headers: bearer(agent.token), payload: {} });
    expect(sends()).toEqual([]);
  });

  it('relatório de avaliações: média geral e por atendente (só gestores)', async () => {
    const { adm, agent, hook, s } = await scenario(app, wuz);
    await enableRating(adm.token);
    for (const [i, score] of [[1, '5'], [2, '3']] as const) {
      const num = `55119999900${i}0`;
      await hook(wuzMsg(`A${i}`, `${num}@s.whatsapp.net`, 'Oi'));
      const t = await prisma.ticket.findFirstOrThrow({ where: { contact: { number: num } } });
      await app.inject({ method: 'POST', url: `/tickets/${t.id}/accept`, headers: bearer(agent.token) });
      await app.inject({ method: 'POST', url: `/tickets/${t.id}/close`, headers: bearer(agent.token), payload: {} });
      await hook(wuzMsg(`B${i}`, `${num}@s.whatsapp.net`, score));
    }
    expect((await app.inject({ method: 'GET', url: '/ratings/summary', headers: bearer(agent.token) })).statusCode).toBe(403);
    const r = (await app.inject({ method: 'GET', url: '/ratings/summary', headers: bearer(adm.token) })).json();
    expect(r.total).toBe(2);
    expect(r.average).toBe(4);
    expect(r.byUser).toEqual([{ userId: s.agent.id, name: 'agente', count: 2, average: 4 }]);
    expect(r.recent).toHaveLength(2);
  });
});

describe('painel de atendimentos', () => {
  it('mostra aguardando por fila e em atendimento por atendente (só gestores)', async () => {
    const { adm, agent, hook, s } = await scenario(app, wuz);
    await hook(wuzMsg('M1', '5511999990000@s.whatsapp.net', 'Oi'));
    await hook(wuzMsg('M2', '5511888880000@s.whatsapp.net', 'Olá', false, 'João'));
    const t = await prisma.ticket.findFirstOrThrow({ where: { contact: { name: 'Maria' } } });
    await app.inject({ method: 'POST', url: `/tickets/${t.id}/accept`, headers: bearer(agent.token) });
    expect((await app.inject({ method: 'GET', url: '/dashboard/live', headers: bearer(agent.token) })).statusCode).toBe(403);
    const d = (await app.inject({ method: 'GET', url: '/dashboard/live', headers: bearer(adm.token) })).json();
    expect(d.totals).toMatchObject({ pending: 1, open: 1 });
    expect(d.pendingByQueue).toEqual([{ queueId: null, name: 'Sem fila', color: expect.any(String), count: 1, oldestWaitingSince: expect.any(String) }]);
    expect(d.agents.find((a: any) => a.id === s.agent.id)).toMatchObject({ open: 1 });
  });
});
