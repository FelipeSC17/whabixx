import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { atLeast, authenticate } from '../auth/guards.js';
import { AppError, badRequest, notFound } from '../errors.js';
import { AFFILIATE_KEY, affiliateDefaults } from '../services/billing.js';
import { getConfig, setConfig } from '../services/sysconfig.js';

export const BRANDING_KEY = 'branding';
export const brandingDefaults = {
  appName: 'Whabixx',
  tagline: 'Atendimento inteligente para sua empresa',
  primaryColor: '#6d4df2',
  /** Logo em data URL (PNG/SVG/JPG/WebP, até ~200 KB). */
  logo: '' as string,
  supportWhatsapp: '',
  supportEmail: '',
  website: '',
  termsText: '',
  privacyText: '',
};

const idParam = z.object({ id: z.coerce.number().int().positive() });
const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use só letras minúsculas, números e hífen').min(3).max(40);

/** Marca, comunicados, ajuda, afiliados e links de WhatsApp. */
export async function platformRoutes(app: FastifyInstance) {
  const { prisma, config } = app;
  const limit = (max: number) => ({ rateLimit: { max: config.NODE_ENV === 'test' ? 10_000 : max, timeWindow: '1 minute' } });

  // ---------------- Público ----------------
  app.get('/public/branding', async () => getConfig(prisma, BRANDING_KEY, brandingDefaults));

  /** Link curto de WhatsApp: conta o clique e manda para a conversa. */
  app.get('/l/:slug', { config: limit(120) }, async (req, reply) => {
    const { slug: s } = z.object({ slug: z.string().max(60) }).parse(req.params);
    const link = await prisma.waLink.findUnique({ where: { slug: s.toLowerCase() }, include: { tenant: { select: { status: true } } } });
    if (!link || link.tenant.status !== 'ACTIVE') return reply.code(404).type('text/html; charset=utf-8').send('<h1>Link não encontrado</h1>');
    await prisma.waLink.update({ where: { id: link.id }, data: { clicks: { increment: 1 } } });
    const url = `https://wa.me/${link.number}${link.message ? `?text=${encodeURIComponent(link.message)}` : ''}`;
    return reply.redirect(url, 302);
  });

  /** Valida um código de indicação (tela /indicacao/:codigo). */
  app.get('/public/referral/:code', { config: limit(60) }, async (req) => {
    const { code } = z.object({ code: z.string().max(40) }).parse(req.params);
    const aff = await getConfig(prisma, AFFILIATE_KEY, affiliateDefaults);
    const t = aff.enabled ? await prisma.tenant.findUnique({ where: { referralCode: code.toUpperCase() }, select: { name: true, status: true } }) : null;
    if (!t || t.status !== 'ACTIVE') throw notFound('Indicação');
    return { company: t.name };
  });

  // ---------------- Logado ----------------
  app.register(async (a) => {
    a.addHook('preHandler', authenticate);

    // Comunicados ativos ainda não lidos por este usuário.
    a.get('/announcements', async (req) => {
      const now = new Date();
      return prisma.announcement.findMany({
        where: {
          active: true, startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }],
          ...(req.user.role === 'AGENT' || req.user.role === 'SUPERVISOR' ? { audience: 'all' } : {}),
          reads: { none: { userId: req.user.sub } },
        },
        orderBy: { startsAt: 'desc' },
        take: 5,
      });
    });
    a.post('/announcements/:id/read', async (req) => {
      const { id } = idParam.parse(req.params);
      await prisma.announcementRead.upsert({ where: { announcementId_userId: { announcementId: id, userId: req.user.sub } }, create: { announcementId: id, userId: req.user.sub }, update: {} });
      return { ok: true };
    });

    a.get('/help', async () => prisma.helpArticle.findMany({ where: { published: true }, orderBy: [{ category: 'asc' }, { position: 'asc' }, { id: 'asc' }] }));

    // ---------- Afiliados (empresa) ----------
    a.get('/affiliate', { preHandler: atLeast('ADMIN') }, async (req) => {
      const aff = await getConfig(prisma, AFFILIATE_KEY, affiliateDefaults);
      let tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: req.user.tenantId } });
      if (aff.enabled && !tenant.referralCode) {
        for (let i = 0; i < 5 && !tenant.referralCode; i++) {
          const code = randomBytes(4).toString('hex').toUpperCase();
          tenant = await prisma.tenant.update({ where: { id: tenant.id }, data: { referralCode: code } }).catch(() => tenant);
        }
      }
      const [referred, commissions] = await Promise.all([
        prisma.tenant.findMany({ where: { referredById: tenant.id }, select: { id: true, name: true, status: true, createdAt: true, plan: { select: { name: true } } }, orderBy: { createdAt: 'desc' } }),
        prisma.affiliateCommission.findMany({ where: { affiliateTenantId: tenant.id }, orderBy: { createdAt: 'desc' }, take: 100 }),
      ]);
      const names = new Map(referred.map((r) => [r.id, r.name]));
      const sum = (st: string) => commissions.filter((c) => c.status === st).reduce((s, c) => s + c.amountCents, 0);
      const settings = await prisma.tenantSetting.findUnique({ where: { tenantId_key: { tenantId: tenant.id, key: 'affiliatePayoutPix' } } });
      return {
        enabled: aff.enabled, percent: aff.percent, months: aff.months, code: tenant.referralCode,
        referred, payoutPix: settings?.value ?? '',
        commissions: commissions.map((c) => ({ ...c, company: names.get(c.referredTenantId) ?? '—' })),
        totals: { pending: sum('PENDING'), paid: sum('PAID') },
      };
    });
    a.put('/affiliate/payout', { preHandler: atLeast('ADMIN') }, async (req) => {
      const { pixKey } = z.object({ pixKey: z.string().trim().max(120) }).parse(req.body);
      await prisma.tenantSetting.upsert({
        where: { tenantId_key: { tenantId: req.user.tenantId, key: 'affiliatePayoutPix' } },
        create: { tenantId: req.user.tenantId, key: 'affiliatePayoutPix', value: pixKey },
        update: { value: pixKey },
      });
      return { ok: true };
    });

    // ---------- Links de WhatsApp ----------
    const linkBody = z.object({ slug, title: z.string().trim().min(1).max(80), number: z.string().trim().min(8).max(20), message: z.string().max(1000).nullable().optional() });
    const cleanNumber = (n: string) => {
      const d = n.replace(/\D/g, '');
      const full = d.length === 10 || d.length === 11 ? `55${d}` : d;
      if (full.length < 12 || full.length > 15) throw badRequest('BAD_PHONE', 'Informe o WhatsApp com DDD');
      return full;
    };
    const slugFree = async (s: string, ignoreId?: number) => {
      const other = await prisma.waLink.findUnique({ where: { slug: s } });
      if (other && other.id !== ignoreId) throw new AppError(409, 'SLUG_TAKEN', 'Este endereço já está em uso, escolha outro');
    };
    a.get('/wa-links', { preHandler: atLeast('SUPERVISOR') }, async (req) => prisma.waLink.findMany({ where: { tenantId: req.user.tenantId }, orderBy: { id: 'desc' } }));
    a.post('/wa-links', { preHandler: atLeast('SUPERVISOR') }, async (req, reply) => {
      const b = linkBody.parse(req.body);
      await slugFree(b.slug);
      return reply.code(201).send(await prisma.waLink.create({ data: { ...b, number: cleanNumber(b.number), tenantId: req.user.tenantId } }));
    });
    a.put('/wa-links/:id', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
      const { id } = idParam.parse(req.params);
      const b = linkBody.parse(req.body);
      if (!(await prisma.waLink.findFirst({ where: { id, tenantId: req.user.tenantId } }))) throw notFound('Link');
      await slugFree(b.slug, id);
      return prisma.waLink.update({ where: { id }, data: { ...b, number: cleanNumber(b.number) } });
    });
    a.delete('/wa-links/:id', { preHandler: atLeast('SUPERVISOR') }, async (req, reply) => {
      const { id } = idParam.parse(req.params);
      if (!(await prisma.waLink.findFirst({ where: { id, tenantId: req.user.tenantId } }))) throw notFound('Link');
      await prisma.waLink.delete({ where: { id } });
      return reply.code(204).send();
    });
  });

  // ---------------- Plataforma (SUPER) ----------------
  app.register(async (s) => {
    s.addHook('preHandler', authenticate);
    s.addHook('preHandler', atLeast('SUPER'));

    s.put('/saas/branding', async (req) => {
      const b = z
        .object({
          appName: z.string().trim().min(2).max(40),
          tagline: z.string().trim().max(120),
          primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
          logo: z.string().max(300_000).refine((v) => !v || /^data:image\/(png|jpeg|svg\+xml|webp);base64,/.test(v), 'Logo precisa ser PNG, JPG, SVG ou WebP'),
          supportWhatsapp: z.string().trim().max(20),
          supportEmail: z.union([z.literal(''), z.string().email()]),
          website: z.union([z.literal(''), z.string().url()]),
          termsText: z.string().max(60_000),
          privacyText: z.string().max(60_000),
        })
        .parse(req.body);
      return setConfig(prisma, BRANDING_KEY, b);
    });

    const annBody = z.object({
      title: z.string().trim().min(1).max(120), body: z.string().trim().min(1).max(4000), level: z.enum(['info', 'warning', 'success']),
      audience: z.enum(['all', 'admins']), startsAt: z.coerce.date().optional(), endsAt: z.coerce.date().nullable().optional(), active: z.boolean().default(true),
    });
    s.get('/saas/announcements', async () => {
      const list = await prisma.announcement.findMany({ orderBy: { id: 'desc' }, include: { _count: { select: { reads: true } } } });
      return list;
    });
    // A data de início vem do servidor da aplicação (o relógio do banco pode estar alguns segundos adiantado).
    s.post('/saas/announcements', async (req, reply) => {
      const b = annBody.parse(req.body);
      return reply.code(201).send(await prisma.announcement.create({ data: { ...b, startsAt: b.startsAt ?? new Date() } }));
    });
    s.put('/saas/announcements/:id', async (req) => {
      const { id } = idParam.parse(req.params);
      if (!(await prisma.announcement.findUnique({ where: { id } }))) throw notFound('Comunicado');
      return prisma.announcement.update({ where: { id }, data: annBody.parse(req.body) });
    });
    s.delete('/saas/announcements/:id', async (req, reply) => {
      const { id } = idParam.parse(req.params);
      await prisma.announcement.deleteMany({ where: { id } });
      return reply.code(204).send();
    });

    const helpBody = z.object({
      category: z.string().trim().min(1).max(60), title: z.string().trim().min(1).max(160), body: z.string().trim().min(1).max(30_000),
      videoUrl: z.union([z.literal(''), z.string().url()]).nullable().optional(), position: z.number().int().min(0).max(999).default(0), published: z.boolean().default(true),
    });
    s.get('/saas/help', async () => prisma.helpArticle.findMany({ orderBy: [{ category: 'asc' }, { position: 'asc' }, { id: 'asc' }] }));
    s.post('/saas/help', async (req, reply) => {
      const b = helpBody.parse(req.body);
      return reply.code(201).send(await prisma.helpArticle.create({ data: { ...b, videoUrl: b.videoUrl || null } }));
    });
    s.put('/saas/help/:id', async (req) => {
      const { id } = idParam.parse(req.params);
      const b = helpBody.parse(req.body);
      if (!(await prisma.helpArticle.findUnique({ where: { id } }))) throw notFound('Artigo');
      return prisma.helpArticle.update({ where: { id }, data: { ...b, videoUrl: b.videoUrl || null } });
    });
    s.delete('/saas/help/:id', async (req, reply) => {
      const { id } = idParam.parse(req.params);
      await prisma.helpArticle.deleteMany({ where: { id } });
      return reply.code(204).send();
    });

    /** Afiliados com comissões, para a plataforma pagar. */
    s.get('/saas/affiliates', async () => {
      const rows = await prisma.affiliateCommission.groupBy({ by: ['affiliateTenantId', 'status'], _sum: { amountCents: true }, _count: true });
      const ids = [...new Set(rows.map((r) => r.affiliateTenantId))];
      const tenants = await prisma.tenant.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, _count: { select: { invoices: true } } } });
      const pix = await prisma.tenantSetting.findMany({ where: { tenantId: { in: ids }, key: 'affiliatePayoutPix' } });
      const referred = await prisma.tenant.groupBy({ by: ['referredById'], where: { referredById: { in: ids } }, _count: true });
      return tenants.map((t) => {
        const of = (st: string) => rows.find((r) => r.affiliateTenantId === t.id && r.status === st)?._sum.amountCents ?? 0;
        return { tenantId: t.id, name: t.name, pending: of('PENDING'), paid: of('PAID'), referred: referred.find((r) => r.referredById === t.id)?._count ?? 0, payoutPix: pix.find((p) => p.tenantId === t.id)?.value ?? '' };
      });
    });
    s.post('/saas/affiliates/:id/pay', async (req) => {
      const { id } = idParam.parse(req.params);
      const r = await prisma.affiliateCommission.updateMany({ where: { affiliateTenantId: id, status: 'PENDING' }, data: { status: 'PAID', paidAt: new Date() } });
      return { paid: r.count };
    });
  });
}
