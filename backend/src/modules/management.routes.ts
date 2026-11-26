import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { atLeast, authenticate } from '../auth/guards.js';
import { AppError, notFound } from '../errors.js';
import { getTenantSettings, publicSettings, saveTenantSettings } from '../services/settings.js';

const idParam = z.object({ id: z.coerce.number().int().positive() });
const ids = z.object({ ids: z.array(z.number().int().positive()).max(500) });
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Cor no formato #RRGGBB');
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Horário no formato HH:MM');
const isUnique = (e: unknown) => (e as { code?: string })?.code === 'P2002';
const conflict = (what: string) => new AppError(409, 'ALREADY_EXISTS', `Já existe ${what} com esse nome`);

/** Etiquetas, motivos de encerramento, equipes, configurações da empresa, avaliações e painel ao vivo. */
export async function managementRoutes(app: FastifyInstance) {
  const { prisma } = app;
  app.addHook('preHandler', authenticate);

  const own = async <T>(finder: () => Promise<T | null>, what: string) => {
    const r = await finder();
    if (!r) throw notFound(what);
    return r;
  };

  // ---------------- Etiquetas ----------------
  const tagBody = z.object({ name: z.string().trim().min(1).max(40), color: color.default('#3fb6d0') });

  app.get('/tags', async (req) =>
    prisma.tag.findMany({
      where: { tenantId: req.user.tenantId },
      orderBy: { name: 'asc' },
      include: { _count: { select: { contacts: true } } },
    }),
  );
  app.post('/tags', { preHandler: atLeast('SUPERVISOR') }, async (req, reply) => {
    const data = tagBody.parse(req.body);
    try {
      return reply.code(201).send(await prisma.tag.create({ data: { ...data, tenantId: req.user.tenantId } }));
    } catch (e) {
      if (isUnique(e)) throw conflict('uma etiqueta');
      throw e;
    }
  });
  app.put('/tags/:id', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const data = tagBody.partial().parse(req.body);
    await own(() => prisma.tag.findFirst({ where: { id, tenantId: req.user.tenantId } }), 'Etiqueta');
    try {
      return await prisma.tag.update({ where: { id }, data });
    } catch (e) {
      if (isUnique(e)) throw conflict('uma etiqueta');
      throw e;
    }
  });
  app.delete('/tags/:id', { preHandler: atLeast('SUPERVISOR') }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    await own(() => prisma.tag.findFirst({ where: { id, tenantId: req.user.tenantId } }), 'Etiqueta');
    await prisma.tag.delete({ where: { id } });
    return reply.code(204).send();
  });
  // Qualquer usuário pode marcar contatos (só com etiquetas da própria empresa).
  app.put('/contacts/:id/tags', async (req) => {
    const { id } = idParam.parse(req.params);
    const { tagIds } = z.object({ tagIds: z.array(z.number().int().positive()).max(50) }).parse(req.body);
    await own(() => prisma.contact.findFirst({ where: { id, tenantId: req.user.tenantId } }), 'Contato');
    const valid = await prisma.tag.findMany({ where: { id: { in: tagIds }, tenantId: req.user.tenantId }, select: { id: true } });
    const contact = await prisma.contact.update({ where: { id }, data: { tags: { set: valid } }, include: { tags: true } });
    app.realtime.toTenant(req.user.tenantId, 'contact:update', contact);
    return contact;
  });

  // ---------------- Motivos de encerramento ----------------
  const reasonBody = z.object({ name: z.string().trim().min(1).max(80), isActive: z.boolean().default(true) });

  app.get('/closing-reasons', async (req) => {
    const { active } = z.object({ active: z.enum(['true', 'false']).optional() }).parse(req.query);
    return prisma.closingReason.findMany({
      where: { tenantId: req.user.tenantId, ...(active === 'true' ? { isActive: true } : {}) },
      orderBy: { name: 'asc' },
    });
  });
  app.post('/closing-reasons', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
    const data = reasonBody.parse(req.body);
    try {
      return reply.code(201).send(await prisma.closingReason.create({ data: { ...data, tenantId: req.user.tenantId } }));
    } catch (e) {
      if (isUnique(e)) throw conflict('um motivo');
      throw e;
    }
  });
  app.put('/closing-reasons/:id', { preHandler: atLeast('ADMIN') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const data = reasonBody.partial().parse(req.body);
    await own(() => prisma.closingReason.findFirst({ where: { id, tenantId: req.user.tenantId } }), 'Motivo');
    try {
      return await prisma.closingReason.update({ where: { id }, data });
    } catch (e) {
      if (isUnique(e)) throw conflict('um motivo');
      throw e;
    }
  });
  app.delete('/closing-reasons/:id', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    await own(() => prisma.closingReason.findFirst({ where: { id, tenantId: req.user.tenantId } }), 'Motivo');
    await prisma.closingReason.delete({ where: { id } });
    return reply.code(204).send();
  });

  // ---------------- Equipes ----------------
  const teamBody = z.object({ name: z.string().trim().min(1).max(60) });
  const teamInclude = { users: { select: { id: true, name: true } } };

  app.get('/teams', async (req) =>
    prisma.team.findMany({ where: { tenantId: req.user.tenantId }, orderBy: { name: 'asc' }, include: teamInclude }),
  );
  app.post('/teams', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
    const data = teamBody.parse(req.body);
    try {
      return reply.code(201).send(await prisma.team.create({ data: { ...data, tenantId: req.user.tenantId }, include: teamInclude }));
    } catch (e) {
      if (isUnique(e)) throw conflict('uma equipe');
      throw e;
    }
  });
  app.put('/teams/:id', { preHandler: atLeast('ADMIN') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const data = teamBody.parse(req.body);
    await own(() => prisma.team.findFirst({ where: { id, tenantId: req.user.tenantId } }), 'Equipe');
    try {
      return await prisma.team.update({ where: { id }, data, include: teamInclude });
    } catch (e) {
      if (isUnique(e)) throw conflict('uma equipe');
      throw e;
    }
  });
  app.put('/teams/:id/users', { preHandler: atLeast('ADMIN') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { userIds } = z.object({ userIds: ids.shape.ids }).parse(req.body);
    await own(() => prisma.team.findFirst({ where: { id, tenantId: req.user.tenantId } }), 'Equipe');
    const valid = await prisma.user.findMany({ where: { id: { in: userIds }, tenantId: req.user.tenantId }, select: { id: true } });
    return prisma.team.update({ where: { id }, data: { users: { set: valid } }, include: teamInclude });
  });
  app.delete('/teams/:id', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    await own(() => prisma.team.findFirst({ where: { id, tenantId: req.user.tenantId } }), 'Equipe');
    await prisma.team.delete({ where: { id } });
    return reply.code(204).send();
  });

  // ---------------- Configurações da empresa ----------------
  const settingsBody = z.object({
    ratingEnabled: z.boolean().optional(),
    ratingMessage: z.string().trim().min(5).max(1000).optional(),
    ratingThanks: z.string().trim().min(1).max(500).optional(),
    requireCloseReason: z.boolean().optional(),
    businessHours: z
      .object({
        enabled: z.boolean(),
        timezone: z.string().min(3).max(60),
        week: z.object(
          Object.fromEntries(
            ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((d) => [
              d,
              z.array(z.tuple([hhmm, hhmm])).max(6),
            ]),
          ),
        ),
        message: z.string().trim().min(1).max(1000),
      })
      .optional(),
    autoAssign: z.enum(['off', 'least_busy', 'round_robin']).optional(),
    aiSuggestEnabled: z.boolean().optional(),
    followUp: z
      .object({ enabled: z.boolean(), afterMinutes: z.number().int().min(5).max(10080), message: z.string().trim().min(1).max(1000) })
      .optional(),
  });
  app.get('/tenant-settings', async (req) => publicSettings(await getTenantSettings(prisma, req.user.tenantId)));
  app.put('/tenant-settings', { preHandler: atLeast('ADMIN') }, async (req) =>
    publicSettings(await saveTenantSettings(prisma, req.user.tenantId, settingsBody.parse(req.body) as never)),
  );

  // ---------------- Avaliações ----------------
  app.get('/ratings/summary', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
    const { days } = z.object({ days: z.coerce.number().int().min(1).max(365).default(30) }).parse(req.query);
    const where = { tenantId: req.user.tenantId, createdAt: { gte: new Date(Date.now() - days * 86_400_000) } };
    const [all, grouped, recent] = await Promise.all([
      prisma.rating.aggregate({ where, _avg: { score: true }, _count: true }),
      prisma.rating.groupBy({ by: ['userId'], where, _avg: { score: true }, _count: true }),
      prisma.rating.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: { ticket: { select: { id: true, contact: { select: { name: true, number: true } }, user: { select: { name: true } } } } },
      }),
    ]);
    const users = await prisma.user.findMany({
      where: { id: { in: grouped.map((g) => g.userId).filter((x): x is number => x !== null) } },
      select: { id: true, name: true },
    });
    const round = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);
    return {
      days,
      total: all._count,
      average: round(all._avg.score),
      byUser: grouped
        .map((g) => ({
          userId: g.userId,
          name: users.find((u) => u.id === g.userId)?.name ?? 'Sem atendente',
          count: g._count,
          average: round(g._avg.score),
        }))
        .sort((a, b) => (b.average ?? 0) - (a.average ?? 0)),
      recent,
    };
  });

  // ---------------- Painel ao vivo ----------------
  app.get('/dashboard/live', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
    const tenantId = req.user.tenantId;
    const [pending, open, queues, agents, byAgent] = await Promise.all([
      prisma.ticket.groupBy({ by: ['queueId'], where: { tenantId, status: 'PENDING' }, _count: true, _min: { lastMessageAt: true } }),
      prisma.ticket.count({ where: { tenantId, status: 'OPEN' } }),
      prisma.queue.findMany({ where: { tenantId }, select: { id: true, name: true, color: true } }),
      prisma.user.findMany({ where: { tenantId, isActive: true }, select: { id: true, name: true, role: true }, orderBy: { name: 'asc' } }),
      prisma.ticket.groupBy({ by: ['userId'], where: { tenantId, status: 'OPEN' }, _count: true }),
    ]);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const closedToday = await prisma.ticket.groupBy({ by: ['userId'], where: { tenantId, status: 'CLOSED', closedAt: { gte: today } }, _count: true });
    return {
      totals: {
        pending: pending.reduce((s, p) => s + p._count, 0),
        open,
        closedToday: closedToday.reduce((s, c) => s + c._count, 0),
      },
      pendingByQueue: pending
        .map((p) => {
          const q = queues.find((x) => x.id === p.queueId);
          return {
            queueId: p.queueId,
            name: q?.name ?? 'Sem fila',
            color: q?.color ?? '#9aa3b5',
            count: p._count,
            /** Última mensagem da conversa que espera há mais tempo. */
            oldestWaitingSince: p._min.lastMessageAt,
          };
        })
        .sort((a, b) => b.count - a.count),
      agents: agents.map((a) => ({
        ...a,
        open: byAgent.find((b) => b.userId === a.id)?._count ?? 0,
        closedToday: closedToday.find((c) => c.userId === a.id)?._count ?? 0,
      })),
    };
  });
}
