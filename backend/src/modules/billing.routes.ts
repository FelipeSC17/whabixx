import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { atLeast, authenticate, invalidateTenantCache } from '../auth/guards.js';
import { AppError, badRequest, notFound } from '../errors.js';
import {
  AFFILIATE_KEY, ASAAS_SECRET, BILLING_KEY, addMonths, affiliateDefaults, cancelOnGateway, createInvoice, getBillingConfig, markPaid, pixFor, pushToGateway,
} from '../services/billing.js';
import { getConfig, hasSecret, setConfig, setSecret } from '../services/sysconfig.js';

const idParam = z.object({ id: z.coerce.number().int().positive() });
const digits = (s: string) => s.replace(/\D/g, '');
/** A fatura só conta como vencida depois que o dia do vencimento termina. */
const overdueCut = () => new Date(Date.now() - 86400000);

const publicInvoice = (i: { id: number; description: string; amountCents: number; dueDate: Date; status: string; paidAt: Date | null; paymentUrl: string | null; notifiedAt: Date | null; method: string | null }) => ({
  id: i.id, description: i.description, amountCents: i.amountCents, dueDate: i.dueDate, status: i.status, paidAt: i.paidAt,
  paymentUrl: i.paymentUrl, notifiedAt: i.notifiedAt, method: i.method, overdue: i.status === 'PENDING' && i.dueDate < overdueCut(),
});

/** Financeiro da empresa e cobrança da plataforma. */
export async function billingRoutes(app: FastifyInstance) {
  const { prisma } = app;

  // ---------------- Aviso de pagamento do Asaas (sem login; autenticado pelo token) ----------------
  app.post('/webhooks/billing/asaas', async (req, reply) => {
    const cfg = await getBillingConfig(app);
    const token = req.headers['asaas-access-token'];
    if (!cfg.webhookToken || token !== cfg.webhookToken) throw new AppError(401, 'UNAUTHORIZED', 'Token inválido');
    const body = z.object({ event: z.string(), payment: z.object({ id: z.string(), externalReference: z.string().nullable().optional() }).passthrough() }).passthrough().parse(req.body);
    if (['PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED_IN_CASH'].includes(body.event)) {
      const inv = await prisma.invoice.findFirst({ where: { OR: [{ externalId: body.payment.id }, { id: Number(body.payment.externalReference?.replace('inv_', '')) || -1 }] } });
      if (inv) {
        await markPaid(app, inv.id, 'asaas');
        invalidateTenantCache(inv.tenantId);
      }
    }
    return reply.send({ received: true });
  });

  // ---------------- Empresa: Financeiro ----------------
  app.register(async (t) => {
    t.addHook('preHandler', authenticate);
    t.addHook('preHandler', atLeast('ADMIN'));

    t.get('/billing', async (req) => {
      const tenant = await prisma.tenant.findUniqueOrThrow({
        where: { id: req.user.tenantId },
        include: { plan: true, _count: { select: { users: true, connections: true } } },
      });
      const [invoices, plans, cfg] = await Promise.all([
        prisma.invoice.findMany({ where: { tenantId: tenant.id, status: { not: 'CANCELED' } }, orderBy: { dueDate: 'desc' }, take: 36 }),
        prisma.plan.findMany({ where: { isActive: true, isPublic: true }, orderBy: { priceCents: 'asc' } }),
        getBillingConfig(app),
      ]);
      return {
        tenant: {
          id: tenant.id, name: tenant.name, status: tenant.status, blockedReason: tenant.blockedReason, dueDate: tenant.dueDate,
          document: tenant.document, billingEmail: tenant.billingEmail, users: tenant._count.users, connections: tenant._count.connections,
        },
        plan: tenant.plan,
        plans,
        invoices: invoices.map(publicInvoice),
        methods: { pix: !!cfg.pixKey, gateway: cfg.gateway },
      };
    });

    t.put('/billing/profile', async (req) => {
      const body = z.object({ document: z.string().trim().max(20).nullable(), billingEmail: z.string().email().toLowerCase().nullable() }).parse(req.body);
      const doc = body.document ? digits(body.document) : null;
      if (doc && doc.length !== 11 && doc.length !== 14) throw badRequest('BAD_DOCUMENT', 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos)');
      await prisma.tenant.update({ where: { id: req.user.tenantId }, data: { document: doc, billingEmail: body.billingEmail } });
      return { ok: true };
    });

    t.post('/billing/plan', async (req) => {
      const { planId } = z.object({ planId: z.number().int().positive() }).parse(req.body);
      const plan = await prisma.plan.findFirst({ where: { id: planId, isActive: true, isPublic: true } });
      if (!plan) throw notFound('Plano');
      const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: req.user.tenantId }, include: { _count: { select: { users: { where: { isActive: true } }, connections: true } } } });
      if (tenant._count.users > plan.maxUsers) throw badRequest('PLAN_TOO_SMALL', `Este plano permite ${plan.maxUsers} usuários e a empresa tem ${tenant._count.users} ativos`);
      if (tenant._count.connections > plan.maxConnections) throw badRequest('PLAN_TOO_SMALL', `Este plano permite ${plan.maxConnections} conexões e a empresa tem ${tenant._count.connections}`);
      await prisma.tenant.update({ where: { id: tenant.id }, data: { planId: plan.id, ...(tenant.dueDate ? {} : { dueDate: new Date() }) } });
      // Faturas em aberto passam a ter o valor do plano novo.
      const open = await prisma.invoice.findMany({ where: { tenantId: tenant.id, status: 'PENDING', kind: 'plan' } });
      for (const inv of open) {
        await cancelOnGateway(app, inv);
        const updated = await prisma.invoice.update({
          where: { id: inv.id },
          data: { planId: plan.id, amountCents: plan.priceCents, description: inv.description.replace(/plano .+? \(/, `plano ${plan.name} (`), externalId: null, paymentUrl: null, gateway: null },
        });
        await pushToGateway(app, updated);
      }
      return { ok: true };
    });

    const ownInvoice = async (tenantId: number, id: number) => {
      const inv = await prisma.invoice.findFirst({ where: { id, tenantId } });
      if (!inv) throw notFound('Fatura');
      return inv;
    };

    /** Dados para pagar: Pix copia e cola e/ou link do gateway. */
    t.get('/billing/invoices/:id/pay', async (req) => {
      const { id } = idParam.parse(req.params);
      let inv = await ownInvoice(req.user.tenantId, id);
      if (inv.status !== 'PENDING') throw badRequest('NOT_PENDING', 'Esta fatura não está em aberto');
      if (!inv.paymentUrl) inv = await pushToGateway(app, inv);
      const cfg = await getBillingConfig(app);
      return {
        invoice: publicInvoice(inv),
        pix: await pixFor(app, inv),
        pixName: cfg.pixName || null,
        paymentUrl: inv.paymentUrl,
        gatewayError: inv.gatewayError ? 'Pagamento automático indisponível no momento; use o Pix.' : null,
      };
    });

    t.post('/billing/invoices/:id/notify', async (req) => {
      const { id } = idParam.parse(req.params);
      const inv = await ownInvoice(req.user.tenantId, id);
      if (inv.status !== 'PENDING') throw badRequest('NOT_PENDING', 'Esta fatura não está em aberto');
      return publicInvoice(await prisma.invoice.update({ where: { id }, data: { notifiedAt: new Date() } }));
    });
  });

  // ---------------- Plataforma (SUPER) ----------------
  app.register(async (s) => {
    s.addHook('preHandler', authenticate);
    s.addHook('preHandler', atLeast('SUPER'));

    s.get('/saas/billing/config', async () => {
      const cfg = await getBillingConfig(app);
      return { ...cfg, asaasKeySet: await hasSecret(prisma, ASAAS_SECRET), webhookUrl: `${app.config.PUBLIC_API_URL}/webhooks/billing/asaas`, affiliate: await getConfig(prisma, AFFILIATE_KEY, affiliateDefaults) };
    });

    s.put('/saas/billing/config', async (req) => {
      const body = z
        .object({
          pixKey: z.string().trim().max(120),
          pixName: z.string().trim().max(60),
          pixCity: z.string().trim().max(40),
          gateway: z.enum(['none', 'asaas']),
          asaasSandbox: z.boolean(),
          asaasApiKey: z.string().trim().max(300).optional(),
          clearAsaasKey: z.boolean().optional(),
          daysBefore: z.number().int().min(0).max(30),
          autoBlock: z.boolean(),
          graceDays: z.number().int().min(0).max(60),
          affiliate: z.object({ enabled: z.boolean(), percent: z.number().min(0).max(90), months: z.number().int().min(0).max(120) }),
        })
        .parse(req.body);
      const cur = await getBillingConfig(app);
      const { asaasApiKey, clearAsaasKey, affiliate, ...rest } = body;
      if (asaasApiKey) await setSecret(prisma, app.cipher, ASAAS_SECRET, asaasApiKey);
      if (clearAsaasKey) await setSecret(prisma, app.cipher, ASAAS_SECRET, null);
      if (rest.gateway === 'asaas' && !(await hasSecret(prisma, ASAAS_SECRET))) throw badRequest('NO_KEY', 'Informe a chave de API do Asaas para usar a cobrança automática');
      await setConfig(prisma, BILLING_KEY, { ...cur, ...rest });
      await setConfig(prisma, AFFILIATE_KEY, affiliate);
      return { ok: true };
    });

    s.get('/saas/invoices', async (req) => {
      const q = z.object({ status: z.enum(['PENDING', 'PAID', 'CANCELED', 'OVERDUE', 'NOTIFIED']).optional(), tenantId: z.coerce.number().int().positive().optional() }).parse(req.query);
      const now = new Date();
      const where = {
        ...(q.tenantId ? { tenantId: q.tenantId } : {}),
        ...(q.status === 'OVERDUE' ? { status: 'PENDING' as const, dueDate: { lt: overdueCut() } } : q.status === 'NOTIFIED' ? { status: 'PENDING' as const, notifiedAt: { not: null } } : q.status ? { status: q.status } : {}),
      };
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      const [items, paidMonth, openSum, overdueSum, mrr] = await Promise.all([
        prisma.invoice.findMany({ where, orderBy: { dueDate: 'desc' }, take: 300, include: { tenant: { select: { id: true, name: true, status: true } } } }),
        prisma.invoice.aggregate({ where: { status: 'PAID', paidAt: { gte: monthStart } }, _sum: { amountCents: true } }),
        prisma.invoice.aggregate({ where: { status: 'PENDING', dueDate: { gte: overdueCut() } }, _sum: { amountCents: true } }),
        prisma.invoice.aggregate({ where: { status: 'PENDING', dueDate: { lt: overdueCut() } }, _sum: { amountCents: true }, _count: true }),
        prisma.tenant.findMany({ where: { status: 'ACTIVE', users: { none: { role: 'SUPER' } } }, select: { plan: { select: { priceCents: true } } } }),
      ]);
      return {
        items: items.map((i) => ({ ...publicInvoice(i), tenant: i.tenant, gatewayError: i.gatewayError, externalId: i.externalId })),
        summary: {
          paidThisMonth: paidMonth._sum.amountCents ?? 0,
          open: openSum._sum.amountCents ?? 0,
          overdue: overdueSum._sum.amountCents ?? 0,
          overdueCount: overdueSum._count,
          mrr: mrr.reduce((a, t) => a + t.plan.priceCents, 0),
        },
      };
    });

    s.post('/saas/invoices/:id/mark-paid', async (req) => {
      const { id } = idParam.parse(req.params);
      const inv = await prisma.invoice.findUnique({ where: { id } });
      if (!inv) throw notFound('Fatura');
      if (inv.status === 'CANCELED') throw badRequest('CANCELED', 'Fatura cancelada');
      const paid = await markPaid(app, id, inv.notifiedAt ? 'pix_manual' : 'manual');
      invalidateTenantCache(inv.tenantId);
      return paid;
    });

    s.post('/saas/invoices/:id/cancel', async (req) => {
      const { id } = idParam.parse(req.params);
      const inv = await prisma.invoice.findUnique({ where: { id } });
      if (!inv) throw notFound('Fatura');
      if (inv.status !== 'PENDING') throw badRequest('NOT_PENDING', 'Só faturas em aberto podem ser canceladas');
      await cancelOnGateway(app, inv);
      return prisma.invoice.update({ where: { id }, data: { status: 'CANCELED' } });
    });

    /** Gera agora a fatura do próximo vencimento da empresa. */
    s.post('/saas/tenants/:id/invoices', async (req, reply) => {
      const { id } = idParam.parse(req.params);
      const tenant = await prisma.tenant.findUnique({ where: { id }, include: { plan: true } });
      if (!tenant) throw notFound('Empresa');
      if (tenant.plan.priceCents <= 0) throw badRequest('FREE_PLAN', 'O plano desta empresa é gratuito');
      // Sem vencimento definido: vence em 3 dias e passa a ser o vencimento da empresa.
      let due = tenant.dueDate;
      if (!due) {
        due = new Date(Date.now() + 3 * 86400000);
        await prisma.tenant.update({ where: { id }, data: { dueDate: due } });
      }
      const dup = await prisma.invoice.findFirst({ where: { tenantId: id, dueDate: due, status: { in: ['PENDING', 'PAID'] } } });
      const target = dup ? addMonths(due, 1) : due;
      return reply.code(201).send(await createInvoice(app, tenant, target));
    });
  });
}
