import type { Invoice, Plan, Tenant } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import { pixPayload } from './pix.js';
import { getConfig, getSecret, setConfig } from './sysconfig.js';
import { invalidateTenantCache } from '../auth/guards.js';

export interface BillingConfig {
  /** Recebimento por Pix manual (chave própria). */
  pixKey: string;
  pixName: string;
  pixCity: string;
  /** Gateway automático. */
  gateway: 'none' | 'asaas';
  asaasSandbox: boolean;
  /** Token que o Asaas manda no aviso de pagamento (gerado pelo Whabixx). */
  webhookToken: string;
  /** Gerar a fatura X dias antes do vencimento. */
  daysBefore: number;
  /** Bloquear (só deixa pagar) depois de X dias de atraso, se ligado. */
  autoBlock: boolean;
  graceDays: number;
}
export interface AffiliateConfig {
  enabled: boolean;
  /** % de cada fatura paga pela empresa indicada. */
  percent: number;
  /** Por quantos meses a comissão vale (0 = sempre). */
  months: number;
}

export const BILLING_KEY = 'billing.config';
export const ASAAS_SECRET = 'billing.asaas.apiKey';
export const AFFILIATE_KEY = 'affiliate.config';

const billingDefaults: BillingConfig = {
  pixKey: '', pixName: '', pixCity: '', gateway: 'none', asaasSandbox: true, webhookToken: '', daysBefore: 5, autoBlock: false, graceDays: 5,
};
export const affiliateDefaults: AffiliateConfig = { enabled: false, percent: 20, months: 12 };

export async function getBillingConfig(app: FastifyInstance) {
  const cfg = await getConfig(app.prisma, BILLING_KEY, billingDefaults);
  if (!cfg.webhookToken) {
    cfg.webhookToken = randomBytes(24).toString('hex');
    await setConfig(app.prisma, BILLING_KEY, cfg);
  }
  return cfg;
}

export const addMonths = (d: Date, n: number) => {
  const x = new Date(d);
  const day = x.getUTCDate();
  x.setUTCMonth(x.getUTCMonth() + n, 1);
  const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();
  x.setUTCDate(Math.min(day, last));
  return x;
};
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const monthLabel = (d: Date) => d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' });
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

// ---------------- Asaas ----------------

export class GatewayError extends Error {}

async function asaas<T = any>(app: FastifyInstance, cfg: BillingConfig, path: string, init: { method?: string; body?: unknown } = {}) {
  const key = await getSecret(app.prisma, app.cipher, ASAAS_SECRET);
  if (!key) throw new GatewayError('Chave do Asaas não configurada');
  const base = app.config.ASAAS_BASE_URL ?? (cfg.asaasSandbox ? 'https://api-sandbox.asaas.com/v3' : 'https://api.asaas.com/v3');
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method: init.method ?? 'GET',
      headers: { 'content-type': 'application/json', access_token: key, 'user-agent': 'Whabixx' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    throw new GatewayError(`Asaas indisponível (${(e as Error).message})`);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.errors?.map((x: { description: string }) => x.description).join('; ') || res.statusText;
    throw new GatewayError(`Asaas: ${msg}`);
  }
  return data as T;
}

/** Cria (uma vez) o cliente da empresa no Asaas e guarda o id. */
async function asaasCustomer(app: FastifyInstance, cfg: BillingConfig, tenant: Tenant) {
  const ref = `tenant_${tenant.id}`;
  const found = await asaas<{ data: { id: string }[] }>(app, cfg, `/customers?externalReference=${ref}`);
  if (found.data?.[0]) return found.data[0].id;
  if (!tenant.document) throw new GatewayError('Informe o CPF ou CNPJ da empresa em Financeiro → Dados de cobrança');
  const c = await asaas<{ id: string }>(app, cfg, '/customers', {
    method: 'POST',
    body: { name: tenant.name, cpfCnpj: tenant.document, email: tenant.billingEmail ?? undefined, externalReference: ref, notificationDisabled: true },
  });
  return c.id;
}

/** Abre a cobrança no gateway (se houver). Falha não impede o Pix manual. */
export async function pushToGateway(app: FastifyInstance, invoice: Invoice) {
  const cfg = await getBillingConfig(app);
  if (cfg.gateway !== 'asaas' || invoice.externalId || invoice.status !== 'PENDING') return invoice;
  try {
    const tenant = await app.prisma.tenant.findUniqueOrThrow({ where: { id: invoice.tenantId } });
    const customer = await asaasCustomer(app, cfg, tenant);
    const due = invoice.dueDate < new Date() ? new Date() : invoice.dueDate;
    const p = await asaas<{ id: string; invoiceUrl: string }>(app, cfg, '/payments', {
      method: 'POST',
      body: { customer, billingType: 'UNDEFINED', value: invoice.amountCents / 100, dueDate: ymd(due), description: invoice.description, externalReference: `inv_${invoice.id}` },
    });
    return app.prisma.invoice.update({ where: { id: invoice.id }, data: { gateway: 'asaas', externalId: p.id, paymentUrl: p.invoiceUrl, gatewayError: null } });
  } catch (e) {
    return app.prisma.invoice.update({ where: { id: invoice.id }, data: { gatewayError: errText(e) } });
  }
}

/** Cancela a cobrança aberta no gateway (melhor esforço). */
export async function cancelOnGateway(app: FastifyInstance, invoice: Invoice) {
  if (invoice.gateway !== 'asaas' || !invoice.externalId) return;
  const cfg = await getBillingConfig(app);
  await asaas(app, cfg, `/payments/${invoice.externalId}`, { method: 'DELETE' }).catch((e) => app.log.warn({ err: e }, 'falha ao cancelar no Asaas'));
}

// ---------------- Faturas ----------------

export async function pixFor(app: FastifyInstance, invoice: Invoice) {
  const cfg = await getBillingConfig(app);
  if (!cfg.pixKey) return null;
  return pixPayload({ key: cfg.pixKey, name: cfg.pixName, city: cfg.pixCity, amountCents: invoice.amountCents, txid: `WBX${invoice.id}`, description: `Fatura ${invoice.id}` });
}

export async function createInvoice(app: FastifyInstance, tenant: Tenant & { plan: Plan }, dueDate: Date) {
  const { appName } = await getConfig(app.prisma, 'branding', { appName: 'Whabixx' });
  const inv = await app.prisma.invoice.create({
    data: { tenantId: tenant.id, planId: tenant.planId, amountCents: tenant.plan.priceCents, dueDate, description: `${appName} — plano ${tenant.plan.name} (${monthLabel(dueDate)})` },
  });
  return pushToGateway(app, inv);
}

/** Pagamento confirmado: renova o vencimento, desbloqueia e gera comissão de afiliado. */
export async function markPaid(app: FastifyInstance, invoiceId: number, method: string) {
  const { prisma } = app;
  const inv = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
  if (inv.status === 'PAID') return inv;
  const paid = await prisma.invoice.update({ where: { id: inv.id }, data: { status: 'PAID', paidAt: new Date(), method } });
  if (inv.kind === 'sms') {
    if (inv.smsCredits) await prisma.smsLedger.create({ data: { tenantId: inv.tenantId, delta: inv.smsCredits, reason: 'purchase', refId: inv.id } });
    app.realtime.toTenant(inv.tenantId, 'billing:update', { invoiceId: inv.id });
    return paid;
  }
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: inv.tenantId } });
  // Fatura do vencimento atual: o próximo vencimento vai um mês para frente.
  // Fatura de um mês antigo (o vencimento já andou): mantém o vencimento atual.
  const nextDue = !tenant.dueDate || inv.dueDate >= tenant.dueDate ? addMonths(inv.dueDate, 1) : tenant.dueDate;
  await prisma.tenant.update({
    where: { id: tenant.id },
    data: { dueDate: nextDue, ...(tenant.blockedReason === 'BILLING' ? { status: 'ACTIVE', blockedReason: null } : {}) },
  });
  if (tenant.referredById) {
    const aff = await getConfig(prisma, AFFILIATE_KEY, affiliateDefaults);
    const withinMonths = !aff.months || addMonths(tenant.createdAt, aff.months) > new Date();
    if (aff.enabled && withinMonths && inv.amountCents > 0) {
      await prisma.affiliateCommission.upsert({
        where: { invoiceId: inv.id },
        create: { affiliateTenantId: tenant.referredById, referredTenantId: tenant.id, invoiceId: inv.id, amountCents: Math.round((inv.amountCents * aff.percent) / 100) },
        update: {},
      });
    }
  }
  invalidateTenantCache(tenant.id);
  app.realtime.toTenant(tenant.id, 'billing:update', { invoiceId: inv.id });
  return paid;
}

/** Rotina do agendador: gera faturas perto do vencimento e bloqueia atrasos (se ligado). */
export async function runBilling(app: FastifyInstance, now = new Date()) {
  const { prisma } = app;
  const cfg = await getBillingConfig(app);
  const horizon = new Date(now.getTime() + cfg.daysBefore * 86400000);
  const due = await prisma.tenant.findMany({
    where: { status: { not: 'INACTIVE' }, dueDate: { not: null, lte: horizon }, plan: { priceCents: { gt: 0 } }, users: { none: { role: 'SUPER' } } },
    include: { plan: true },
    take: 200,
  });
  for (const t of due) {
    const exists = await prisma.invoice.findFirst({ where: { tenantId: t.id, kind: 'plan', status: { in: ['PENDING', 'PAID'] }, dueDate: t.dueDate! } });
    if (!exists) await createInvoice(app, t, t.dueDate!).catch((e) => app.log.error({ err: e, tenantId: t.id }, 'falha ao gerar fatura'));
  }
  if (cfg.autoBlock) {
    const limit = new Date(now.getTime() - cfg.graceDays * 86400000);
    const late = await prisma.invoice.findMany({ where: { kind: 'plan', status: 'PENDING', dueDate: { lt: limit }, tenant: { status: 'ACTIVE' } }, select: { tenantId: true }, distinct: ['tenantId'] });
    for (const { tenantId } of late) {
      await prisma.tenant.update({ where: { id: tenantId }, data: { status: 'BLOCKED', blockedReason: 'BILLING' } });
      invalidateTenantCache(tenantId);
      app.realtime.toTenant(tenantId, 'billing:update', { blocked: true });
    }
  }
}
