import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { atLeast, authenticate } from '../auth/guards.js';
import { AppError, badRequest, notFound } from '../errors.js';
import { PROVIDERS } from '../providers/registry.js';
import { schedulerHealth } from '../services/scheduler.js';
import { getConfig, setConfig } from '../services/sysconfig.js';

export const PLATFORM_KEY = 'platform.settings';
export const platformDefaults = {
  /** Novas empresas podem se cadastrar sozinhas pela tela de cadastro. */
  signupEnabled: true,
  /** Plano usado no cadastro quando a pessoa não escolhe (null = o mais barato público). */
  signupPlanId: null as number | null,
};

const idParam = z.object({ id: z.coerce.number().int().positive() });
const startedAt = new Date();

/** Painel SaaS: monitoramento, uso, administradores, acessos e configurações gerais. */
export async function saasAdminRoutes(app: FastifyInstance) {
  const { prisma } = app;
  app.addHook('preHandler', authenticate);
  app.addHook('preHandler', atLeast('SUPER'));

  /** Saúde da plataforma. */
  app.get('/saas/monitor', async () => {
    const t0 = Date.now();
    let dbOk = true;
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      dbOk = false;
    }
    const dbMs = Date.now() - t0;
    const engines = await Promise.all(
      PROVIDERS.map(async (p) => {
        const d = (await app.providers.describe())[p];
        if (!d.enabled || !d.url) return { name: p, configured: false, online: null as boolean | null, ms: null as number | null };
        const s = Date.now();
        const online = await fetch(d.url, { signal: AbortSignal.timeout(4000) }).then(() => true).catch(() => false);
        return { name: p, configured: true, online, ms: Date.now() - s };
      }),
    );
    const since = new Date(Date.now() - 86_400_000);
    const [tenants, conns, msgs24, open, users] = await Promise.all([
      prisma.tenant.groupBy({ by: ['status'], _count: true }),
      prisma.connection.groupBy({ by: ['provider', 'status'], _count: true }),
      prisma.message.count({ where: { createdAt: { gte: since } } }),
      prisma.ticket.count({ where: { status: { in: ['PENDING', 'OPEN'] } } }),
      prisma.user.count({ where: { isActive: true } }),
    ]);
    const mem = process.memoryUsage();
    return {
      ok: dbOk && schedulerHealth().ok,
      database: { ok: dbOk, ms: dbMs },
      scheduler: schedulerHealth(),
      engines,
      app: { startedAt, uptimeSec: Math.round(process.uptime()), node: process.version, memoryMb: Math.round(mem.rss / 1048576) },
      counts: {
        tenants: Object.fromEntries(tenants.map((t) => [t.status, t._count])),
        connections: conns.map((c) => ({ provider: c.provider, status: c.status, total: c._count })),
        messages24h: msgs24,
        openTickets: open,
        activeUsers: users,
      },
    };
  });

  /** Uso por empresa (últimos 30 dias). */
  app.get('/saas/usage', async () => {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const tenants = await prisma.tenant.findMany({
      include: { plan: { select: { name: true, maxUsers: true, maxConnections: true } }, _count: { select: { users: true, connections: true, contacts: true } } },
      orderBy: { id: 'asc' },
    });
    const msgs = await prisma.message.groupBy({ by: ['tenantId'], where: { createdAt: { gte: since } }, _count: true });
    const tickets = await prisma.ticket.groupBy({ by: ['tenantId'], where: { createdAt: { gte: since } }, _count: true });
    const lastMsg = await prisma.message.groupBy({ by: ['tenantId'], _max: { createdAt: true } });
    return tenants.map((t) => ({
      id: t.id, name: t.name, status: t.status, plan: t.plan.name,
      users: t._count.users, maxUsers: t.plan.maxUsers, connections: t._count.connections, maxConnections: t.plan.maxConnections, contacts: t._count.contacts,
      messages30d: msgs.find((m) => m.tenantId === t.id)?._count ?? 0,
      tickets30d: tickets.find((m) => m.tenantId === t.id)?._count ?? 0,
      lastActivity: lastMsg.find((m) => m.tenantId === t.id)?._max.createdAt ?? null,
    }));
  });

  // ---------------- Administradores da plataforma ----------------
  app.get('/saas/admins', async () =>
    prisma.user.findMany({ where: { role: 'SUPER' }, select: { id: true, name: true, email: true, isActive: true, createdAt: true }, orderBy: { id: 'asc' } }),
  );

  app.post('/saas/admins', async (req, reply) => {
    const b = z.object({ name: z.string().trim().min(2).max(120), email: z.string().email().toLowerCase(), password: z.string().min(10).max(200) }).parse(req.body);
    if (await prisma.user.findUnique({ where: { email: b.email } })) throw new AppError(409, 'EMAIL_IN_USE', 'Este e-mail já está cadastrado');
    const u = await prisma.user.create({
      data: { tenantId: req.user.tenantId, name: b.name, email: b.email, role: 'SUPER', passwordHash: await bcrypt.hash(b.password, 10) },
      select: { id: true, name: true, email: true, isActive: true, createdAt: true },
    });
    return reply.code(201).send(u);
  });

  app.put('/saas/admins/:id', async (req) => {
    const { id } = idParam.parse(req.params);
    const b = z.object({ isActive: z.boolean() }).parse(req.body);
    const u = await prisma.user.findFirst({ where: { id, role: 'SUPER' } });
    if (!u) throw notFound('Administrador');
    if (!b.isActive) {
      if (id === req.user.sub) throw badRequest('SELF', 'Você não pode desativar a si mesmo');
      if ((await prisma.user.count({ where: { role: 'SUPER', isActive: true } })) <= 1) throw badRequest('LAST_ADMIN', 'A plataforma precisa de pelo menos um administrador ativo');
      await prisma.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    return prisma.user.update({ where: { id }, data: { isActive: b.isActive }, select: { id: true, name: true, email: true, isActive: true, createdAt: true } });
  });

  // ---------------- Acessos ----------------
  app.get('/saas/logins', async (req) => {
    const q = z.object({ result: z.enum(['all', 'success', 'failure']).default('all'), email: z.string().trim().max(120).optional() }).parse(req.query);
    const where = {
      ...(q.result === 'success' ? { success: true } : q.result === 'failure' ? { success: false } : {}),
      ...(q.email ? { email: { contains: q.email.toLowerCase() } } : {}),
    };
    const since = new Date(Date.now() - 86_400_000);
    const [items, failures24h] = await Promise.all([
      prisma.loginEvent.findMany({ where, orderBy: { id: 'desc' }, take: 300 }),
      prisma.loginEvent.count({ where: { success: false, createdAt: { gte: since } } }),
    ]);
    return { items, failures24h };
  });

  /** Encerra todas as sessões de um usuário (ele precisa entrar de novo). */
  app.post('/saas/users/:id/revoke-sessions', async (req) => {
    const { id } = idParam.parse(req.params);
    if (!(await prisma.user.findUnique({ where: { id } }))) throw notFound('Usuário');
    const r = await prisma.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    return { revoked: r.count };
  });

  // ---------------- Configurações gerais ----------------
  app.get('/saas/settings', async () => {
    const [cfg, plans] = await Promise.all([getConfig(prisma, PLATFORM_KEY, platformDefaults), prisma.plan.findMany({ where: { isActive: true }, select: { id: true, name: true, isPublic: true } })]);
    return { ...cfg, signupEnv: app.config.SIGNUP_ENABLED, plans };
  });
  app.put('/saas/settings', async (req) => {
    const b = z.object({ signupEnabled: z.boolean(), signupPlanId: z.number().int().positive().nullable() }).parse(req.body);
    if (b.signupPlanId && !(await prisma.plan.findFirst({ where: { id: b.signupPlanId, isActive: true } }))) throw notFound('Plano');
    return setConfig(prisma, PLATFORM_KEY, b);
  });
}
