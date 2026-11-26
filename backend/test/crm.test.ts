import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { bearer, login, makeApp, resetDb, seedBasics } from './helpers.js';
import { prisma } from '../src/db.js';

let app: FastifyInstance;
beforeAll(async () => { app = await makeApp(); });
afterAll(async () => { await app.close(); });
beforeEach(async () => { await resetDb(); });

async function setup() {
  const s = await seedBasics();
  const adm = await login(app, 'admin@acme.test');
  const agent = await login(app, 'agente@acme.test');
  const other = await login(app, 'admin@outra.test');
  const get = (tok: string, url: string) => app.inject({ method: 'GET', url, headers: bearer(tok) });
  const send = (tok: string, method: 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) => app.inject({ method, url, headers: bearer(tok), payload: payload as object });
  return { s, adm, agent, other, get, send };
}

describe('funis e Kanban', () => {
  it('cria o funil padrão, cartão entra na 1ª etapa e ganhar/perder marca o fechamento', async () => {
    const { s, adm, agent, get, send } = await setup();
    const pipes = (await get(agent.token, '/pipelines')).json();
    expect(pipes).toHaveLength(1);
    expect(pipes[0].stages.map((x: { name: string }) => x.name)).toEqual(['Novo', 'Qualificado', 'Proposta', 'Negociação', 'Ganho', 'Perdido']);
    const [novo, , , , ganho] = pipes[0].stages;
    const c = await prisma.contact.create({ data: { tenantId: s.acme.id, name: 'Rita', number: '5511911112222' } });

    const r = await send(agent.token, 'POST', '/deals', { pipelineId: pipes[0].id, title: 'Bolo de casamento', value: 850.5, contactId: c.id });
    expect(r.statusCode).toBe(201);
    const deal = r.json();
    expect(deal).toMatchObject({ stageId: novo.id, ownerId: s.agent.id, closedAt: null, contact: { name: 'Rita' } });
    expect(Number(deal.value)).toBe(850.5);

    const won = (await send(agent.token, 'POST', `/deals/${deal.id}/move`, { stageId: ganho.id })).json();
    expect(won.closedAt).not.toBeNull();
    const back = (await send(agent.token, 'POST', `/deals/${deal.id}/move`, { stageId: novo.id })).json();
    expect(back.closedAt).toBeNull();

    const totals = (await get(adm.token, '/pipelines')).json()[0].stages[0];
    expect(totals).toMatchObject({ dealCount: 1, dealValue: 850.5 });
    expect((await get(agent.token, `/pipelines/${pipes[0].id}/deals?search=rita`)).json()).toHaveLength(1);
  });

  it('isola empresas e recusa etapa de outro funil', async () => {
    const { adm, other, get, send } = await setup();
    const p = (await get(adm.token, '/pipelines')).json()[0];
    const deal = (await send(adm.token, 'POST', '/deals', { pipelineId: p.id, title: 'X' })).json();
    expect((await get(other.token, `/deals/${deal.id}`)).statusCode).toBe(404);
    expect((await send(other.token, 'POST', `/deals/${deal.id}/move`, { stageId: p.stages[1].id })).statusCode).toBe(404);
    const p2 = (await send(adm.token, 'POST', '/pipelines', { name: 'Pós-venda', stages: [{ name: 'Contato' }, { name: 'Resolvido', kind: 'WON' }] })).json();
    expect((await send(adm.token, 'POST', `/deals/${deal.id}/move`, { stageId: p2.stages[0].id })).statusCode).toBe(400);
  });

  it('editar funil: não apaga etapa com cartões e não exclui o último funil', async () => {
    const { adm, agent, get, send } = await setup();
    const p = (await get(adm.token, '/pipelines')).json()[0];
    await send(adm.token, 'POST', '/deals', { pipelineId: p.id, title: 'X' });
    const keepAllButFirst = p.stages.slice(1).map((x: { id: number; name: string; color: string; kind: string }) => ({ id: x.id, name: x.name, color: x.color, kind: x.kind }));
    const r1 = await send(adm.token, 'PUT', `/pipelines/${p.id}`, { name: 'Vendas', stages: keepAllButFirst });
    expect(r1.json().code).toBe('STAGE_HAS_DEALS');
    const renamed = [{ id: p.stages[0].id, name: 'Entrada', color: '#123456' }, ...keepAllButFirst.slice(0, 2), { name: 'Nova etapa' }];
    const r2 = await send(adm.token, 'PUT', `/pipelines/${p.id}`, { name: 'Comercial', stages: renamed });
    expect(r2.statusCode).toBe(200);
    expect(r2.json().stages.map((x: { name: string }) => x.name)).toEqual(['Entrada', 'Qualificado', 'Proposta', 'Nova etapa']);
    expect((await send(agent.token, 'PUT', `/pipelines/${p.id}`, { name: 'Y', stages: renamed })).statusCode).toBe(403);
    expect((await send(adm.token, 'DELETE', `/pipelines/${p.id}`)).json().code).toBe('LAST_PIPELINE');
  });
});

describe('tarefas', () => {
  it('atendente vê só as suas; supervisor vê todas; concluir e atrasadas', async () => {
    const { s, adm, agent, get, send } = await setup();
    const past = new Date(Date.now() - 3_600_000).toISOString();
    const t1 = (await send(agent.token, 'POST', '/tasks', { title: 'Ligar para Rita', dueAt: past, priority: 'HIGH' })).json();
    expect(t1.assigneeId).toBe(s.agent.id);
    await send(adm.token, 'POST', '/tasks', { title: 'Tarefa do admin' });
    await send(adm.token, 'POST', '/tasks', { title: 'Para o atendente', assigneeId: s.agent.id });

    expect((await get(agent.token, '/tasks')).json().map((t: { title: string }) => t.title).sort()).toEqual(['Ligar para Rita', 'Para o atendente']);
    expect((await get(adm.token, '/tasks')).json()).toHaveLength(3);
    expect((await get(agent.token, '/tasks?status=overdue')).json().map((t: { id: number }) => t.id)).toEqual([t1.id]);

    const adminTask = (await get(adm.token, '/tasks?mine=true')).json()[0];
    expect((await send(agent.token, 'POST', `/tasks/${adminTask.id}/toggle`)).statusCode).toBe(404);

    expect((await send(agent.token, 'POST', `/tasks/${t1.id}/toggle`)).json()).toMatchObject({ done: true });
    expect((await get(agent.token, '/tasks?status=done')).json()).toHaveLength(1);
    expect((await get(agent.token, '/tasks?status=overdue')).json()).toHaveLength(0);
  });
});
