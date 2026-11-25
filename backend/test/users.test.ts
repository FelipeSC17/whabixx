import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { bearer, login, makeApp, resetDb, seedBasics } from './helpers.js';

let app: FastifyInstance;
beforeAll(async () => { app = await makeApp(); });
afterAll(async () => { await app.close(); });
beforeEach(async () => { await resetDb(); });

describe('usuários', () => {
  it('admin lista só os usuários da própria empresa', async () => {
    await seedBasics();
    const { token } = await login(app, 'admin@acme.test');
    const r = await app.inject({ method: 'GET', url: '/users', headers: bearer(token) });
    expect(r.statusCode).toBe(200);
    const emails = r.json().map((u: { email: string }) => u.email).sort();
    expect(emails).toEqual(['admin@acme.test', 'agente@acme.test']);
    expect(r.json()[0].passwordHash).toBeUndefined();
  });

  it('atendente não pode criar usuários', async () => {
    await seedBasics();
    const { token } = await login(app, 'agente@acme.test');
    const r = await app.inject({ method: 'POST', url: '/users', headers: bearer(token), payload: { name: 'Nina', email: 'n@acme.test', password: 'Senha#123', role: 'AGENT' } });
    expect(r.statusCode).toBe(403);
  });

  it('respeita o limite de usuários do plano', async () => {
    await seedBasics(); // plano com maxUsers=2 e a Acme já tem 2
    const { token } = await login(app, 'admin@acme.test');
    const r = await app.inject({ method: 'POST', url: '/users', headers: bearer(token), payload: { name: 'Nina', email: 'n@acme.test', password: 'Senha#123', role: 'AGENT' } });
    expect(r.statusCode).toBe(400);
    expect(r.json().code).toBe('PLAN_USER_LIMIT');
  });

  it('admin cria, edita e remove usuário dentro do limite', async () => {
    const s = await seedBasics();
    const { prisma } = await import('../src/db.js');
    await prisma.plan.update({ where: { id: s.plan.id }, data: { maxUsers: 5 } });
    const { token } = await login(app, 'admin@acme.test');
    const c = await app.inject({ method: 'POST', url: '/users', headers: bearer(token), payload: { name: 'Novo', email: 'novo@acme.test', password: 'Senha#123', role: 'SUPERVISOR' } });
    expect(c.statusCode).toBe(201);
    const id = c.json().id;
    const u = await app.inject({ method: 'PUT', url: `/users/${id}`, headers: bearer(token), payload: { name: 'Novo Nome', isActive: false } });
    expect(u.statusCode).toBe(200);
    expect(u.json()).toMatchObject({ name: 'Novo Nome', isActive: false });
    const d = await app.inject({ method: 'DELETE', url: `/users/${id}`, headers: bearer(token) });
    expect(d.statusCode).toBe(204);
  });

  it('admin não cria SUPER e não mexe em usuário de outra empresa', async () => {
    const s = await seedBasics();
    const { token } = await login(app, 'admin@acme.test');
    const sup = await app.inject({ method: 'POST', url: '/users', headers: bearer(token), payload: { name: 'Sara', email: 's@acme.test', password: 'Senha#123', role: 'SUPER' } });
    expect(sup.statusCode).toBe(403);
    const other = await app.inject({ method: 'PUT', url: `/users/${s.otherAdmin.id}`, headers: bearer(token), payload: { name: 'hack' } });
    expect(other.statusCode).toBe(404);
  });

  it('diretório: atendente vê só id e nome dos colegas ativos da empresa', async () => {
    await seedBasics();
    const { token } = await login(app, 'agente@acme.test');
    const r = await app.inject({ method: 'GET', url: '/users/directory', headers: bearer(token) });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual([
      { id: expect.any(Number), name: 'admin' },
      { id: expect.any(Number), name: 'agente' },
    ]);
  });

  it('ninguém apaga a si mesmo', async () => {
    const s = await seedBasics();
    const { token } = await login(app, 'admin@acme.test');
    const r = await app.inject({ method: 'DELETE', url: `/users/${s.admin.id}`, headers: bearer(token) });
    expect(r.statusCode).toBe(400);
  });
});
