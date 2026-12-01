import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { bearer, login, makeApp, resetDb, seedBasics } from './helpers.js';
import { fakeEvolution, fakeWuzapi, type FakeServer } from './fakes.js';
import { prisma } from '../src/db.js';

let app: FastifyInstance;
let wuz: FakeServer;
let evo: FakeServer;
beforeAll(async () => { app = await makeApp({ PUBLIC_API_URL: 'http://api.test' }); });
afterAll(async () => { await app.close(); });
beforeEach(async () => {
  await resetDb();
  wuz = await fakeWuzapi('ADM');
  evo = await fakeEvolution('EVOKEY');
});
afterEach(async () => { await wuz.close(); await evo.close(); });

async function setupProviders() {
  const s = await seedBasics();
  await prisma.plan.update({ where: { id: s.plan.id }, data: { maxConnections: 2 } });
  const sup = await login(app, 'super@whabixx.test');
  for (const [name, url, token] of [['WUZAPI', wuz.url, 'ADM'], ['EVOLUTION', evo.url, 'EVOKEY']]) {
    const r = await app.inject({ method: 'PUT', url: `/system/providers/${name}`, headers: bearer(sup.token), payload: { url, token, enabled: true } });
    expect(r.statusCode).toBe(200);
  }
  const adm = await login(app, 'admin@acme.test');
  return { s, sup, adm };
}

const create = (token: string, name: string, provider: string) =>
  app.inject({ method: 'POST', url: '/connections', headers: bearer(token), payload: { name, provider } });

describe('configuração dos motores (SaaS)', () => {
  it('só o SUPER configura; o token nunca volta na resposta e fica cifrado no banco', async () => {
    const { sup, adm } = await setupProviders();
    expect((await app.inject({ method: 'PUT', url: '/system/providers/WUZAPI', headers: bearer(adm.token), payload: { url: 'http://x', token: 'y', enabled: true } })).statusCode).toBe(403);
    const r = await app.inject({ method: 'GET', url: '/system/providers', headers: bearer(sup.token) });
    expect(r.json().WUZAPI).toEqual({ url: wuz.url, enabled: true, hasToken: true });
    expect(JSON.stringify(r.json())).not.toContain('ADM');
    const raw = await prisma.systemSetting.findUnique({ where: { key: 'provider.WUZAPI.token' } });
    expect(raw!.value).not.toContain('ADM');
    expect(raw!.value.startsWith('v1:')).toBe(true);
  });

  it('atualizar sem token mantém o token anterior', async () => {
    const { sup } = await setupProviders();
    await app.inject({ method: 'PUT', url: '/system/providers/WUZAPI', headers: bearer(sup.token), payload: { url: wuz.url, enabled: true } });
    const r = await app.inject({ method: 'GET', url: '/system/providers', headers: bearer(sup.token) });
    expect(r.json().WUZAPI.hasToken).toBe(true);
  });

  it('empresa vê quais motores estão disponíveis', async () => {
    const { adm, sup } = await setupProviders();
    await app.inject({ method: 'PUT', url: '/system/providers/EVOLUTION', headers: bearer(sup.token), payload: { url: evo.url, enabled: false } });
    const r = await app.inject({ method: 'GET', url: '/system/providers/available', headers: bearer(adm.token) });
    expect(r.json()).toEqual(['WUZAPI', 'WHATSAPP_CLOUD', 'INSTAGRAM', 'MESSENGER', 'TELEGRAM', 'WEBCHAT', 'EMAIL']); // Telegram e chat do site não dependem de servidor externo
  });
});

describe('conexões', () => {
  it('cria conexão WuzAPI: instância criada no motor com webhook assinado', async () => {
    const { adm } = await setupProviders();
    const r = await create(adm.token, 'Vendas', 'WUZAPI');
    expect(r.statusCode).toBe(201);
    const c = r.json();
    expect(c).toMatchObject({ name: 'Vendas', provider: 'WUZAPI', status: 'DISCONNECTED' });
    expect(c.instanceToken).toBeUndefined();
    expect(c.webhookSecret).toBeUndefined();
    const db = await prisma.connection.findUniqueOrThrow({ where: { id: c.id } });
    expect(wuz.state.users[0].webhook).toBe(`http://api.test/webhooks/WUZAPI/${c.id}/${db.webhookSecret}`);
    expect(db.instanceToken).toMatch(/^v1:/);
  });

  it('conecta (QR) nos dois motores', async () => {
    const { adm } = await setupProviders();
    const w = (await create(adm.token, 'A', 'WUZAPI')).json();
    const e = (await create(adm.token, 'B', 'EVOLUTION')).json();
    const rw = await app.inject({ method: 'POST', url: `/connections/${w.id}/connect`, headers: bearer(adm.token) });
    expect(rw.json()).toMatchObject({ status: 'QRCODE', qrCode: 'data:image/png;base64,QRWUZ' });
    const re = await app.inject({ method: 'POST', url: `/connections/${e.id}/connect`, headers: bearer(adm.token) });
    expect(re.json()).toMatchObject({ status: 'QRCODE', qrCode: 'data:image/png;base64,QREVO' });
  });

  it('respeita o limite de conexões do plano', async () => {
    const { adm } = await setupProviders();
    await create(adm.token, 'A', 'WUZAPI');
    await create(adm.token, 'B', 'EVOLUTION');
    const r = await create(adm.token, 'C', 'WUZAPI');
    expect(r.statusCode).toBe(400);
    expect(r.json().code).toBe('PLAN_CONNECTION_LIMIT');
  });

  it('motor desligado ou fora do ar dá erro claro e não deixa conexão órfã', async () => {
    const { adm, sup } = await setupProviders();
    await app.inject({ method: 'PUT', url: '/system/providers/EVOLUTION', headers: bearer(sup.token), payload: { url: evo.url, enabled: false } });
    expect((await create(adm.token, 'X', 'EVOLUTION')).statusCode).toBe(400);
    await app.inject({ method: 'PUT', url: '/system/providers/WUZAPI', headers: bearer(sup.token), payload: { url: 'http://127.0.0.1:1', enabled: true } });
    const r = await create(adm.token, 'Y', 'WUZAPI');
    expect(r.statusCode).toBe(502);
    expect(await prisma.connection.count()).toBe(0);
  });

  it('empresa não enxerga nem mexe em conexão de outra', async () => {
    const { adm } = await setupProviders();
    const c = (await create(adm.token, 'A', 'WUZAPI')).json();
    const other = await login(app, 'admin@outra.test');
    expect((await app.inject({ method: 'GET', url: '/connections', headers: bearer(other.token) })).json()).toEqual([]);
    expect((await app.inject({ method: 'POST', url: `/connections/${c.id}/connect`, headers: bearer(other.token) })).statusCode).toBe(404);
  });

  it('atendente não cria conexão', async () => {
    await setupProviders();
    const ag = await login(app, 'agente@acme.test');
    expect((await create(ag.token, 'A', 'WUZAPI')).statusCode).toBe(403);
  });

  it('remove a conexão e a instância no motor', async () => {
    const { adm } = await setupProviders();
    const c = (await create(adm.token, 'A', 'EVOLUTION')).json();
    const d = await app.inject({ method: 'DELETE', url: `/connections/${c.id}`, headers: bearer(adm.token) });
    expect(d.statusCode).toBe(204);
    expect(Object.keys(evo.state.instances)).toHaveLength(0);
    expect(await prisma.connection.count()).toBe(0);
  });

  it('envio de teste usa o motor da conexão', async () => {
    const { adm } = await setupProviders();
    const c = (await create(adm.token, 'A', 'WUZAPI')).json();
    const r = await app.inject({ method: 'POST', url: `/connections/${c.id}/send-test`, headers: bearer(adm.token), payload: { to: '5511999990000', text: 'teste' } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ id: 'MSGWUZ1' });
  });
});

describe('webhooks dos motores', () => {
  it('QR e conexão chegam pelo webhook e atualizam a conexão', async () => {
    const { adm } = await setupProviders();
    const c = (await create(adm.token, 'A', 'EVOLUTION')).json();
    const { webhookSecret } = await prisma.connection.findUniqueOrThrow({ where: { id: c.id } });
    const url = `/webhooks/EVOLUTION/${c.id}/${webhookSecret}`;
    await app.inject({ method: 'POST', url, payload: { event: 'qrcode.updated', data: { qrcode: { base64: 'data:image/png;base64,NOVO' } } } });
    let db = await prisma.connection.findUniqueOrThrow({ where: { id: c.id } });
    expect(db).toMatchObject({ status: 'QRCODE', qrCode: 'data:image/png;base64,NOVO' });
    await app.inject({ method: 'POST', url, payload: { event: 'connection.update', data: { state: 'open', wuid: '5511977776666@s.whatsapp.net' } } });
    db = await prisma.connection.findUniqueOrThrow({ where: { id: c.id } });
    expect(db).toMatchObject({ status: 'CONNECTED', qrCode: null, phone: '5511977776666' });
  });

  it('recusa segredo errado ou motor trocado', async () => {
    const { adm } = await setupProviders();
    const c = (await create(adm.token, 'A', 'WUZAPI')).json();
    const { webhookSecret } = await prisma.connection.findUniqueOrThrow({ where: { id: c.id } });
    const bad = await app.inject({ method: 'POST', url: `/webhooks/WUZAPI/${c.id}/errado`, payload: { type: 'Connected' } });
    expect(bad.statusCode).toBe(404);
    const swapped = await app.inject({ method: 'POST', url: `/webhooks/EVOLUTION/${c.id}/${webhookSecret}`, payload: {} });
    expect(swapped.statusCode).toBe(404);
    const db = await prisma.connection.findUniqueOrThrow({ where: { id: c.id } });
    expect(db.status).toBe('DISCONNECTED');
  });
});
