import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { bearer, login, makeApp, resetDb, seedBasics } from './helpers.js';
import { prisma } from '../src/db.js';

let app: FastifyInstance;
beforeAll(async () => { app = await makeApp(); });
afterAll(async () => { await app.close(); });
beforeEach(async () => { await resetDb(); });

describe('auth', () => {
  it('faz login e devolve tokens + usuário sem a senha', async () => {
    await seedBasics();
    const { body } = await login(app, 'admin@acme.test');
    expect(body.accessToken).toBeTypeOf('string');
    expect(body.refreshToken).toBeTypeOf('string');
    expect(body.user).toMatchObject({ email: 'admin@acme.test', role: 'ADMIN' });
    expect(body.user.passwordHash).toBeUndefined();
  });

  it('recusa senha errada e e-mail inexistente com a mesma mensagem', async () => {
    await seedBasics();
    const a = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'admin@acme.test', password: 'x' } });
    const b = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'nao@existe.test', password: 'x' } });
    expect(a.statusCode).toBe(401);
    expect(b.statusCode).toBe(401);
    expect(a.json().message).toBe(b.json().message);
  });

  it('recusa usuário inativo e empresa bloqueada', async () => {
    const s = await seedBasics();
    await prisma.user.update({ where: { id: s.agent.id }, data: { isActive: false } });
    const r1 = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'agente@acme.test', password: 'Senha#123' } });
    expect(r1.statusCode).toBe(401);
    await prisma.tenant.update({ where: { id: s.acme.id }, data: { status: 'BLOCKED' } });
    const r2 = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'admin@acme.test', password: 'Senha#123' } });
    expect(r2.statusCode).toBe(403);
  });

  it('/auth/me exige token e devolve o usuário', async () => {
    await seedBasics();
    expect((await app.inject({ method: 'GET', url: '/auth/me' })).statusCode).toBe(401);
    const { token } = await login(app, 'agente@acme.test');
    const me = await app.inject({ method: 'GET', url: '/auth/me', headers: bearer(token) });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ email: 'agente@acme.test', role: 'AGENT', tenant: { name: 'Acme' } });
  });

  it('refresh troca o token (rotação) e o antigo deixa de valer', async () => {
    await seedBasics();
    const { refreshToken } = await login(app, 'admin@acme.test');
    const r1 = await app.inject({ method: 'POST', url: '/auth/refresh', payload: { refreshToken } });
    expect(r1.statusCode).toBe(200);
    expect(r1.json().refreshToken).not.toBe(refreshToken);
    const again = await app.inject({ method: 'POST', url: '/auth/refresh', payload: { refreshToken } });
    expect(again.statusCode).toBe(401);
  });

  it('logout revoga o refresh token', async () => {
    await seedBasics();
    const { token, refreshToken } = await login(app, 'admin@acme.test');
    const out = await app.inject({ method: 'POST', url: '/auth/logout', headers: bearer(token), payload: { refreshToken } });
    expect(out.statusCode).toBe(204);
    const r = await app.inject({ method: 'POST', url: '/auth/refresh', payload: { refreshToken } });
    expect(r.statusCode).toBe(401);
  });

  it('signup cria empresa no plano público + admin, e recusa e-mail repetido', async () => {
    await seedBasics();
    const payload = { companyName: 'Padaria Sol', name: 'Ana', email: 'ana@padaria.test', password: 'Senha#123' };
    const r = await app.inject({ method: 'POST', url: '/auth/signup', payload });
    expect(r.statusCode).toBe(201);
    expect(r.json().user).toMatchObject({ email: 'ana@padaria.test', role: 'ADMIN' });
    const dup = await app.inject({ method: 'POST', url: '/auth/signup', payload });
    expect(dup.statusCode).toBe(409);
  });

  it('aceita POST com content-type JSON e corpo vazio; recusa JSON quebrado', async () => {
    await seedBasics();
    const { token } = await login(app, 'admin@acme.test');
    const empty = await app.inject({ method: 'POST', url: '/auth/logout', headers: { ...bearer(token), 'content-type': 'application/json' }, payload: '' });
    expect(empty.statusCode).toBe(400); // corpo vazio vira {} e cai na validação (falta refreshToken), não em erro de parser
    expect(empty.json().code).toBe('VALIDATION');
    const broken = await app.inject({ method: 'POST', url: '/auth/login', headers: { 'content-type': 'application/json' }, payload: '{oops' });
    expect(broken.statusCode).toBe(400);
  });

  it('signup pode ser desligado por configuração', async () => {
    const closed = await makeApp({ SIGNUP_ENABLED: 'false' });
    await seedBasics();
    const r = await closed.inject({ method: 'POST', url: '/auth/signup', payload: { companyName: 'X', name: 'X', email: 'x@x.test', password: 'Senha#123' } });
    expect(r.statusCode).toBe(403);
    await closed.close();
  });
});
