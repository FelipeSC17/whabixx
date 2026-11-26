import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { bearer, login, makeApp, resetDb, seedBasics } from './helpers.js';
import { fakeAsaas, type FakeServer } from './fakes.js';
import { prisma } from '../src/db.js';
import { crc16, pixPayload } from '../src/services/pix.js';
import { runBilling } from '../src/services/billing.js';

let app: FastifyInstance;
let asaas: FakeServer;
beforeAll(async () => {
  asaas = await fakeAsaas();
  app = await makeApp({ ASAAS_BASE_URL: asaas.url, PUBLIC_API_URL: 'http://api.test' });
});
afterAll(async () => { await app.close(); await asaas.close(); });
beforeEach(async () => {
  await resetDb();
  for (const k of Object.keys(asaas.state)) delete asaas.state[k];
  asaas.calls.length = 0;
});

const DAY = 86400000;
const baseConfig = { pixKey: 'financeiro@whabixx.com.br', pixName: 'Whabixx Tecnologia', pixCity: 'São Paulo', gateway: 'none', asaasSandbox: true, daysBefore: 5, autoBlock: false, graceDays: 5, affiliate: { enabled: false, percent: 20, months: 12 } };

async function setup() {
  const s = await seedBasics();
  await prisma.plan.update({ where: { id: s.plan.id }, data: { priceCents: 9900, maxUsers: 5 } });
  const sup = await login(app, 'super@whabixx.test');
  const adm = await login(app, 'admin@acme.test');
  const config = (over: object = {}) => app.inject({ method: 'PUT', url: '/saas/billing/config', headers: bearer(sup.token), payload: { ...baseConfig, ...over } });
  return { s, sup, adm, config };
}

describe('Pix copia e cola', () => {
  it('gera o código no padrão do Banco Central, com CRC válido', () => {
    expect(crc16('123456789')).toBe('29B1');
    const code = pixPayload({ key: 'financeiro@whabixx.com.br', name: 'Whabixx Tecnologia', city: 'São Paulo', amountCents: 9900, txid: 'WBX12' });
    expect(code.startsWith('000201')).toBe(true);
    expect(code).toContain('0014br.gov.bcb.pix0125financeiro@whabixx.com.br');
    expect(code).toContain('540599.00');
    expect(code).toContain('5918WHABIXX TECNOLOGIA');
    expect(code).toContain('6009SAO PAULO');
    expect(code).toContain('62090505WBX12');
    expect(code.slice(-4)).toBe(crc16(code.slice(0, -4)));
  });
});

describe('cobrança', () => {
  it('gera a fatura antes do vencimento, mostra o Pix e renova ao confirmar o pagamento', async () => {
    const { s, sup, adm, config } = await setup();
    expect((await config()).statusCode).toBe(200);
    const due = new Date(Date.now() + 3 * DAY);
    await prisma.tenant.update({ where: { id: s.acme.id }, data: { dueDate: due } });

    await runBilling(app);
    await runBilling(app);
    const invs = await prisma.invoice.findMany({ where: { tenantId: s.acme.id } });
    expect(invs).toHaveLength(1);
    expect(invs[0]).toMatchObject({ amountCents: 9900, status: 'PENDING' });

    const fin = (await app.inject({ method: 'GET', url: '/billing', headers: bearer(adm.token) })).json();
    expect(fin.invoices).toHaveLength(1);
    expect(fin.methods.pix).toBe(true);

    const pay = (await app.inject({ method: 'GET', url: `/billing/invoices/${invs[0].id}/pay`, headers: bearer(adm.token) })).json();
    expect(pay.pix).toMatch(/^000201.*540599\.00/);
    await app.inject({ method: 'POST', url: `/billing/invoices/${invs[0].id}/notify`, headers: bearer(adm.token) });

    const notified = (await app.inject({ method: 'GET', url: '/saas/invoices?status=NOTIFIED', headers: bearer(sup.token) })).json();
    expect(notified.items.map((i: { id: number }) => i.id)).toEqual([invs[0].id]);
    expect(notified.summary.mrr).toBe(19800); // Acme e Outra no plano de R$ 99

    const paid = await app.inject({ method: 'POST', url: `/saas/invoices/${invs[0].id}/mark-paid`, headers: bearer(sup.token) });
    expect(paid.json()).toMatchObject({ status: 'PAID', method: 'pix_manual' });
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: s.acme.id } });
    expect(t.dueDate!.getUTCMonth()).toBe((due.getUTCMonth() + 1) % 12);
    // Outra empresa não vê a fatura
    const other = await login(app, 'admin@outra.test');
    expect((await app.inject({ method: 'GET', url: `/billing/invoices/${invs[0].id}/pay`, headers: bearer(other.token) })).statusCode).toBe(404);
  });

  it('atraso bloqueia (se ligado): admin só acessa o Financeiro; pagamento pelo Asaas desbloqueia', async () => {
    const { s, adm, config } = await setup();
    expect((await config({ gateway: 'asaas' })).json().code).toBe('NO_KEY');
    expect((await config({ gateway: 'asaas', asaasApiKey: 'ASAAS_TEST_KEY', autoBlock: true, graceDays: 2 })).statusCode).toBe(200);
    await prisma.tenant.update({ where: { id: s.acme.id }, data: { dueDate: new Date(Date.now() - 3 * DAY), document: '12345678000199' } });

    await runBilling(app);
    const inv = await prisma.invoice.findFirstOrThrow({ where: { tenantId: s.acme.id } });
    expect(inv).toMatchObject({ gateway: 'asaas', externalId: 'pay_1' });
    expect(inv.paymentUrl).toContain('asaas');
    expect(asaas.state.customers[0]).toMatchObject({ cpfCnpj: '12345678000199', externalReference: `tenant_${s.acme.id}` });
    expect(await prisma.tenant.findUniqueOrThrow({ where: { id: s.acme.id } })).toMatchObject({ status: 'BLOCKED', blockedReason: 'BILLING' });

    // Admin entra, mas só o Financeiro funciona; atendente não entra.
    const adm2 = await login(app, 'admin@acme.test');
    expect((await app.inject({ method: 'GET', url: '/contacts', headers: bearer(adm2.token) })).statusCode).toBe(402);
    expect((await app.inject({ method: 'GET', url: '/billing', headers: bearer(adm2.token) })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'agente@acme.test', password: 'Senha#123' } })).statusCode).toBe(403);
    // Token antigo do admin também respeita o bloqueio
    expect((await app.inject({ method: 'GET', url: '/contacts', headers: bearer(adm.token) })).statusCode).toBe(402);

    const { webhookToken } = (await app.inject({ method: 'GET', url: '/saas/billing/config', headers: bearer((await login(app, 'super@whabixx.test')).token) })).json();
    const hook = (token: string) => app.inject({ method: 'POST', url: '/webhooks/billing/asaas', headers: { 'asaas-access-token': token }, payload: { event: 'PAYMENT_RECEIVED', payment: { id: 'pay_1', externalReference: `inv_${inv.id}` } } });
    expect((await hook('errado')).statusCode).toBe(401);
    expect((await hook(webhookToken)).statusCode).toBe(200);
    expect(await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).toMatchObject({ status: 'PAID', method: 'asaas' });
    expect(await prisma.tenant.findUniqueOrThrow({ where: { id: s.acme.id } })).toMatchObject({ status: 'ACTIVE', blockedReason: null });
    expect((await app.inject({ method: 'GET', url: '/contacts', headers: bearer(adm2.token) })).statusCode).toBe(200);
  });

  it('troca de plano respeita os limites e atualiza a fatura em aberto', async () => {
    const { s, adm, config } = await setup();
    await config();
    const small = await prisma.plan.create({ data: { name: 'Mini', maxUsers: 1, maxConnections: 1, priceCents: 4900, isPublic: true } });
    const big = await prisma.plan.create({ data: { name: 'Pro', maxUsers: 10, maxConnections: 3, priceCents: 19900, isPublic: true } });
    expect((await app.inject({ method: 'POST', url: '/billing/plan', headers: bearer(adm.token), payload: { planId: small.id } })).json().code).toBe('PLAN_TOO_SMALL');
    await prisma.tenant.update({ where: { id: s.acme.id }, data: { dueDate: new Date(Date.now() + DAY) } });
    await runBilling(app);
    expect((await app.inject({ method: 'POST', url: '/billing/plan', headers: bearer(adm.token), payload: { planId: big.id } })).statusCode).toBe(200);
    const inv = await prisma.invoice.findFirstOrThrow({ where: { tenantId: s.acme.id } });
    expect(inv.amountCents).toBe(19900);
    expect(inv.description).toContain('plano Pro');
  });
});

describe('afiliados', () => {
  it('indicação no cadastro, teste grátis e comissão sobre a fatura paga', async () => {
    const { s, sup, adm, config } = await setup();
    await config({ affiliate: { enabled: true, percent: 20, months: 12 } });
    await prisma.plan.update({ where: { id: s.plan.id }, data: { trialDays: 14 } });
    const aff = (await app.inject({ method: 'GET', url: '/affiliate', headers: bearer(adm.token) })).json();
    expect(aff.code).toMatch(/^[0-9A-F]{8}$/);
    expect((await app.inject({ method: 'GET', url: `/public/referral/${aff.code}` })).json()).toEqual({ company: 'Acme' });

    const r = await app.inject({ method: 'POST', url: '/auth/signup', payload: { companyName: 'Doces da Lu', name: 'Lu', email: 'lu@doces.test', password: 'Senha#2026', ref: aff.code.toLowerCase() } });
    expect(r.statusCode).toBe(201);
    const novo = await prisma.tenant.findFirstOrThrow({ where: { name: 'Doces da Lu' } });
    expect(novo.referredById).toBe(s.acme.id);
    expect(Math.round((novo.dueDate!.getTime() - Date.now()) / DAY)).toBe(14);

    const inv = await prisma.invoice.create({ data: { tenantId: novo.id, amountCents: 9900, dueDate: novo.dueDate!, description: 'teste' } });
    await app.inject({ method: 'POST', url: `/saas/invoices/${inv.id}/mark-paid`, headers: bearer(sup.token) });
    const after = (await app.inject({ method: 'GET', url: '/affiliate', headers: bearer(adm.token) })).json();
    expect(after.totals).toEqual({ pending: 1980, paid: 0 });
    expect(after.referred.map((t: { name: string }) => t.name)).toEqual(['Doces da Lu']);

    const list = (await app.inject({ method: 'GET', url: '/saas/affiliates', headers: bearer(sup.token) })).json();
    expect(list[0]).toMatchObject({ name: 'Acme', pending: 1980, referred: 1 });
    await app.inject({ method: 'POST', url: `/saas/affiliates/${s.acme.id}/pay`, headers: bearer(sup.token) });
    expect((await app.inject({ method: 'GET', url: '/affiliate', headers: bearer(adm.token) })).json().totals).toEqual({ pending: 0, paid: 1980 });
  });
});

describe('marca, comunicados, ajuda e links', () => {
  it('marca pública, comunicados por público, ajuda e link curto de WhatsApp', async () => {
    const { sup, adm } = await setup();
    const agent = await login(app, 'agente@acme.test');
    expect((await app.inject({ method: 'GET', url: '/public/branding' })).json().appName).toBe('Whabixx');
    const brand = { appName: 'MeuZap', tagline: 'Atendimento', primaryColor: '#123456', logo: '', supportWhatsapp: '5511999999999', supportEmail: '', website: '', termsText: 'Termos', privacyText: '' };
    expect((await app.inject({ method: 'PUT', url: '/saas/branding', headers: bearer(adm.token), payload: brand })).statusCode).toBe(403);
    expect((await app.inject({ method: 'PUT', url: '/saas/branding', headers: bearer(sup.token), payload: brand })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/public/branding' })).json()).toMatchObject({ appName: 'MeuZap', primaryColor: '#123456' });

    const ann = (await app.inject({ method: 'POST', url: '/saas/announcements', headers: bearer(sup.token), payload: { title: 'Manutenção', body: 'Domingo 2h', level: 'warning', audience: 'admins' } })).json();
    expect((await app.inject({ method: 'GET', url: '/announcements', headers: bearer(adm.token) })).json()).toHaveLength(1);
    expect((await app.inject({ method: 'GET', url: '/announcements', headers: bearer(agent.token) })).json()).toHaveLength(0);
    await app.inject({ method: 'POST', url: `/announcements/${ann.id}/read`, headers: bearer(adm.token) });
    expect((await app.inject({ method: 'GET', url: '/announcements', headers: bearer(adm.token) })).json()).toHaveLength(0);

    await app.inject({ method: 'POST', url: '/saas/help', headers: bearer(sup.token), payload: { category: 'Primeiros passos', title: 'Conectar o WhatsApp', body: 'Vá em Conexões...' } });
    await app.inject({ method: 'POST', url: '/saas/help', headers: bearer(sup.token), payload: { category: 'Rascunhos', title: 'Oculto', body: 'x', published: false } });
    expect((await app.inject({ method: 'GET', url: '/help', headers: bearer(agent.token) })).json().map((h: { title: string }) => h.title)).toEqual(['Conectar o WhatsApp']);

    const link = await app.inject({ method: 'POST', url: '/wa-links', headers: bearer(adm.token), payload: { slug: 'promo-natal', title: 'Promoção', number: '(11) 91234-5678', message: 'Quero a promoção de Natal!' } });
    expect(link.json().number).toBe('5511912345678');
    expect((await app.inject({ method: 'POST', url: '/wa-links', headers: bearer(adm.token), payload: { slug: 'promo-natal', title: 'X', number: '11912345678' } })).statusCode).toBe(409);
    const go = await app.inject({ method: 'GET', url: '/l/promo-natal' });
    expect(go.statusCode).toBe(302);
    expect(go.headers.location).toBe('https://wa.me/5511912345678?text=Quero%20a%20promo%C3%A7%C3%A3o%20de%20Natal!');
    expect((await prisma.waLink.findFirstOrThrow()).clicks).toBe(1);
    expect((await app.inject({ method: 'GET', url: '/l/nao-existe' })).statusCode).toBe(404);
  });
});
