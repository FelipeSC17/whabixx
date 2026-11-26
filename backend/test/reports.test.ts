import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { bearer, makeApp, resetDb } from './helpers.js';
import { fakeWuzapi, type FakeServer } from './fakes.js';
import { scenario, wuzMsg } from './scenario.js';
import { prisma } from '../src/db.js';
import { reportCatalog } from '../src/services/reports.js';

let app: FastifyInstance;
let wuz: FakeServer;
let online: number[] = [];
beforeAll(async () => {
  app = await makeApp({ PUBLIC_API_URL: 'http://api.test' });
  app.realtime.onlineUsers = () => online;
});
afterAll(async () => { await app.close(); });
beforeEach(async () => { await resetDb(); wuz = await fakeWuzapi('ADM'); online = []; });
afterEach(async () => { await wuz.close(); });

/** Duas conversas: uma atendida e encerrada com nota, outra só aguardando. */
async function withData() {
  const sc = await scenario(app, wuz);
  const { hook, agent, adm } = sc;
  await hook(wuzMsg('A1', '5511911112222@s.whatsapp.net', 'Oi, quero um bolo', false, 'Rita'));
  await hook(wuzMsg('B1', '5521933334444@s.whatsapp.net', 'Bom dia', false, 'Caio'));
  const rita = await prisma.ticket.findFirstOrThrow({ where: { contact: { number: '5511911112222' } } });
  await app.inject({ method: 'POST', url: `/tickets/${rita.id}/accept`, headers: bearer(agent.token) });
  await app.inject({ method: 'POST', url: `/tickets/${rita.id}/messages`, headers: bearer(agent.token), payload: { body: 'Olá Rita!' } });
  await app.inject({ method: 'POST', url: `/tickets/${rita.id}/close`, headers: bearer(agent.token), payload: { reason: 'Venda feita' } });
  await prisma.rating.create({ data: { tenantId: sc.s.acme.id, ticketId: rita.id, userId: sc.s.agent.id, score: 5 } });
  const report = (key: string, qs = '') => app.inject({ method: 'GET', url: `/reports/${key}${qs}`, headers: bearer(adm.token) });
  return { ...sc, rita, report };
}

describe('relatórios', () => {
  it('todos os relatórios disponíveis rodam sem erro', async () => {
    const { report } = await withData();
    for (const r of reportCatalog()) {
      const res = await report(r.key);
      expect(res.statusCode, r.key).toBe(200);
      const body = res.json();
      expect(body.available, r.key).toBe(r.available);
      if (r.available) expect(Array.isArray(body.rows), r.key).toBe(true);
    }
    expect((await report('nao-existe')).statusCode).toBe(404);
  });

  it('marca a primeira resposta humana e calcula atendimentos, desempenho e SLA', async () => {
    const { rita, report, s } = await withData();
    const t = await prisma.ticket.findUniqueOrThrow({ where: { id: rita.id } });
    expect(t.firstResponseAt).not.toBeNull();

    const byDay = (await report('atendimentos-por-dia')).json();
    expect(byDay.kpis).toEqual([{ label: 'Abertos', value: 2, type: 'number' }, { label: 'Encerrados', value: 1, type: 'number' }]);
    expect(byDay.rows).toHaveLength(30);

    const perf = (await report('desempenho-atendentes')).json();
    const ag = perf.rows.find((r: { atendente: string }) => r.atendente === s.agent.name);
    expect(ag).toMatchObject({ atendimentos: 1, encerrados: 1, mensagens: 1, nota: 5 });
    expect(ag.primeira).toBeGreaterThanOrEqual(0);

    const sla = (await report('sla-primeira-resposta', '?slaMinutes=10')).json();
    expect(sla.kpis[0]).toMatchObject({ label: 'Dentro do SLA', value: 50 });
    expect(sla.kpis[2]).toMatchObject({ label: 'Ainda sem resposta', value: 1 });

    expect((await report('motivos-encerramento')).json().rows).toEqual([{ motivo: 'Venda feita', total: 1, parte: 100 }]);
    const states = (await report('contatos-por-estado')).json().rows.map((r: { estado: string }) => r.estado).sort();
    expect(states).toEqual(['RJ', 'SP']);
    // Filtro de atendente
    const onlyAgent = (await report('atendimentos-por-dia', `?userId=${s.agent.id}`)).json();
    expect(onlyAgent.kpis[0].value).toBe(1);
  });

  it('atendente não acessa relatórios; período inválido é recusado', async () => {
    const { agent, adm } = await withData();
    expect((await app.inject({ method: 'GET', url: '/reports', headers: bearer(agent.token) })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/reports/avaliacoes?from=ontem', headers: bearer(adm.token) })).statusCode).toBe(400);
  });

  it('registra a distribuição automática', async () => {
    const { adm, hook, s, report } = await withData();
    await app.inject({ method: 'PUT', url: '/tenant-settings', headers: bearer(adm.token), payload: { autoAssign: 'round_robin' } });
    online = [s.agent.id];
    await hook(wuzMsg('C1', '5531955556666@s.whatsapp.net', 'Olá', false, 'Duda'));
    const r = (await report('distribuicao-automatica')).json();
    expect(r.rows).toEqual([{ atendente: s.agent.name, total: 1, parte: 100, rodizio: 1, menos_ocupado: 0 }]);
  });
});

describe('painel', () => {
  it('supervisor vê a empresa; atendente vê os próprios números', async () => {
    const { adm, agent } = await withData();
    const d = (await app.inject({ method: 'GET', url: '/dashboard?days=7', headers: bearer(adm.token) })).json();
    expect(d.scope).toBe('tenant');
    expect(d.kpis).toMatchObject({ abertos: 2, encerrados: 1, aguardando: 1, nota: 5, recebidas: 2, enviadas: 1 });
    expect(d.series).toHaveLength(7);
    expect(d.series.at(-1)).toMatchObject({ abertos: 2, encerrados: 1 });
    expect(d.agents[0]).toMatchObject({ encerrados: 1, nota: 5 });
    const mine = (await app.inject({ method: 'GET', url: '/dashboard', headers: bearer(agent.token) })).json();
    expect(mine.scope).toBe('mine');
    expect(mine.kpis).toMatchObject({ abertos: 1, encerrados: 1 });
    expect(mine.agents).toEqual([]);
  });
});

describe('registros de exclusão e alteração', () => {
  it('guarda quem apagou/alterou, com o nome do registro e sem senhas', async () => {
    const { adm, s } = await withData();
    const c = await prisma.contact.findFirstOrThrow({ where: { number: '5521933334444' } });
    await app.inject({ method: 'PUT', url: `/contacts/${c.id}`, headers: bearer(adm.token), payload: { name: 'Caio Prado', number: c.number } });
    await app.inject({ method: 'PUT', url: `/users/${s.agent.id}`, headers: bearer(adm.token), payload: { name: 'Agente', password: 'NovaSenha#2026' } });
    const tag = await prisma.tag.create({ data: { tenantId: s.acme.id, name: 'VIP' } });
    await app.inject({ method: 'DELETE', url: `/tags/${tag.id}`, headers: bearer(adm.token) });
    // Tentativa em registro de outra empresa não gera log (404)
    const other = await prisma.tag.create({ data: { tenantId: s.other.id, name: 'Alheia' } });
    expect((await app.inject({ method: 'DELETE', url: `/tags/${other.id}`, headers: bearer(adm.token) })).statusCode).toBe(404);

    const del = (await app.inject({ method: 'GET', url: '/audit-logs?action=DELETE', headers: bearer(adm.token) })).json();
    expect(del.items).toHaveLength(1);
    expect(del.items[0]).toMatchObject({ entity: 'Etiqueta', label: 'VIP', userName: s.admin.name });

    const upd = (await app.inject({ method: 'GET', url: '/audit-logs?action=UPDATE', headers: bearer(adm.token) })).json();
    const contactLog = upd.items.find((i: { entity: string }) => i.entity === 'Contato');
    expect(contactLog).toMatchObject({ label: 'Caio', details: { name: 'Caio Prado' } });
    const userLog = upd.items.find((i: { entity: string }) => i.entity === 'Usuário');
    expect(userLog?.details.password).toBe('••••');
    expect(upd.entities).toEqual(expect.arrayContaining(['Contato', 'Usuário']));

    const login = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'agente@acme.test', password: 'Senha#123' } });
    const agentTok = login.json().accessToken;
    if (agentTok) expect((await app.inject({ method: 'GET', url: '/audit-logs?action=DELETE', headers: bearer(agentTok) })).statusCode).toBe(403);
  });
});
