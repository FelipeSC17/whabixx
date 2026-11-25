import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { bearer, login, makeApp, resetDb, seedBasics } from './helpers.js';

let app: FastifyInstance;
beforeAll(async () => { app = await makeApp(); });
afterAll(async () => { await app.close(); });
beforeEach(async () => { await resetDb(); });

describe('painel SaaS (empresas e planos)', () => {
  it('só o SUPER acessa empresas e planos', async () => {
    await seedBasics();
    const { token } = await login(app, 'admin@acme.test');
    expect((await app.inject({ method: 'GET', url: '/tenants', headers: bearer(token) })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/plans', headers: bearer(token), payload: { name: 'X', maxUsers: 1, maxConnections: 1 } })).statusCode).toBe(403);
  });

  it('SUPER cria plano e empresa com admin, e bloqueia a empresa', async () => {
    await seedBasics();
    const { token } = await login(app, 'super@whabixx.test');
    const plan = await app.inject({ method: 'POST', url: '/plans', headers: bearer(token), payload: { name: 'Pro', maxUsers: 10, maxConnections: 3, priceCents: 9900, isPublic: true } });
    expect(plan.statusCode).toBe(201);
    const t = await app.inject({
      method: 'POST', url: '/tenants', headers: bearer(token),
      payload: { name: 'Loja Nova', planId: plan.json().id, admin: { name: 'Bia', email: 'bia@loja.test', password: 'Senha#123' } },
    });
    expect(t.statusCode).toBe(201);
    expect(t.json()).toMatchObject({ name: 'Loja Nova', status: 'ACTIVE' });
    await login(app, 'bia@loja.test');
    const blk = await app.inject({ method: 'PUT', url: `/tenants/${t.json().id}`, headers: bearer(token), payload: { status: 'BLOCKED' } });
    expect(blk.statusCode).toBe(200);
    const denied = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'bia@loja.test', password: 'Senha#123' } });
    expect(denied.statusCode).toBe(403);
  });

  it('lista de empresas traz plano e quantidade de usuários', async () => {
    await seedBasics();
    const { token } = await login(app, 'super@whabixx.test');
    const r = await app.inject({ method: 'GET', url: '/tenants', headers: bearer(token) });
    const acme = r.json().find((t: { name: string }) => t.name === 'Acme');
    expect(acme).toMatchObject({ plan: { name: 'Básico' }, userCount: 2 });
  });

  it('planos públicos ficam disponíveis sem login (para cadastro)', async () => {
    await seedBasics();
    const r = await app.inject({ method: 'GET', url: '/plans/public' });
    expect(r.statusCode).toBe(200);
    expect(r.json().map((p: { name: string }) => p.name)).toContain('Básico');
  });
});
