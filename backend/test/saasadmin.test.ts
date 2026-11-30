import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { bearer, login, makeApp, resetDb, seedBasics } from './helpers.js';
import { prisma } from '../src/db.js';

let app: FastifyInstance;
beforeAll(async () => { app = await makeApp(); });
afterAll(async () => { await app.close(); });
beforeEach(async () => { await resetDb(); });

describe('Painel SaaS', () => {
  it('monitoramento e uso por empresa só para a plataforma', async () => {
    const s = await seedBasics();
    const sup = await login(app, 'super@whabixx.test');
    const adm = await login(app, 'admin@acme.test');
    expect((await app.inject({ method: 'GET', url: '/saas/monitor', headers: bearer(adm.token) })).statusCode).toBe(403);
    const m = (await app.inject({ method: 'GET', url: '/saas/monitor', headers: bearer(sup.token) })).json();
    expect(m.database.ok).toBe(true);
    expect(m.engines.map((e: { name: string }) => e.name)).toEqual(['WUZAPI', 'EVOLUTION']);
    expect(m.counts.tenants).toMatchObject({ ACTIVE: 3 });
    const usage = (await app.inject({ method: 'GET', url: '/saas/usage', headers: bearer(sup.token) })).json();
    expect(usage.find((u: { id: number }) => u.id === s.acme.id)).toMatchObject({ name: 'Acme', users: 2, maxUsers: 2, connections: 0 });
  });

  it('administradores da plataforma: cria, não desativa o último nem a si mesmo', async () => {
    const s = await seedBasics();
    const sup = await login(app, 'super@whabixx.test');
    const novo = await app.inject({ method: 'POST', url: '/saas/admins', headers: bearer(sup.token), payload: { name: 'Suporte', email: 'suporte@whabixx.test', password: 'SenhaForte#2026' } });
    expect(novo.statusCode).toBe(201);
    expect((await app.inject({ method: 'PUT', url: `/saas/admins/${s.superUser.id}`, headers: bearer(sup.token), payload: { isActive: false } })).json().code).toBe('SELF');
    expect((await app.inject({ method: 'PUT', url: `/saas/admins/${novo.json().id}`, headers: bearer(sup.token), payload: { isActive: false } })).json().isActive).toBe(false);
    expect((await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'suporte@whabixx.test', password: 'SenhaForte#2026' } })).statusCode).toBe(401);
  });

  it('registra os acessos e encerra sessões', async () => {
    const s = await seedBasics();
    await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'admin@acme.test', password: 'errada' } });
    const adm = await login(app, 'admin@acme.test');
    const sup = await login(app, 'super@whabixx.test');
    const logs = (await app.inject({ method: 'GET', url: '/saas/logins?email=acme', headers: bearer(sup.token) })).json();
    expect(logs.items.map((l: { success: boolean; reason: string | null }) => [l.success, l.reason])).toEqual([[true, null], [false, 'Senha incorreta']]);
    expect(logs.failures24h).toBe(1);
    const r = (await app.inject({ method: 'POST', url: `/saas/users/${s.admin.id}/revoke-sessions`, headers: bearer(sup.token) })).json();
    expect(r.revoked).toBe(1);
    expect((await app.inject({ method: 'POST', url: '/auth/refresh', payload: { refreshToken: adm.refreshToken } })).statusCode).toBe(401);
  });

  it('cadastro aberto/fechado e plano padrão do cadastro', async () => {
    const s = await seedBasics();
    const sup = await login(app, 'super@whabixx.test');
    const pro = await prisma.plan.create({ data: { name: 'Pro', maxUsers: 5, maxConnections: 2, isPublic: false } });
    await app.inject({ method: 'PUT', url: '/saas/settings', headers: bearer(sup.token), payload: { signupEnabled: true, signupPlanId: pro.id } });
    const ok = await app.inject({ method: 'POST', url: '/auth/signup', payload: { companyName: 'Doce Lar', name: 'Lia', email: 'lia@doce.test', password: 'Senha#2026' } });
    expect(ok.statusCode).toBe(201);
    expect((await prisma.tenant.findFirstOrThrow({ where: { name: 'Doce Lar' } })).planId).toBe(pro.id);
    await app.inject({ method: 'PUT', url: '/saas/settings', headers: bearer(sup.token), payload: { signupEnabled: false, signupPlanId: null } });
    expect((await app.inject({ method: 'POST', url: '/auth/signup', payload: { companyName: 'X', name: 'Xx', email: 'x@x.test', password: 'Senha#2026' } })).statusCode).toBe(403);
    expect(s.plan.id).toBeGreaterThan(0);
  });
});
