import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { atLeast, authenticate } from '../auth/guards.js';
import { AppError, badRequest, notFound } from '../errors.js';

const idParam = z.object({ id: z.coerce.number().int().positive() });
const optId = z.number().int().positive().nullable().optional();
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);

const stageInput = z.object({
  id: z.number().int().positive().optional(),
  name: z.string().trim().min(1).max(40),
  color: color.default('#7c5cff'),
  kind: z.enum(['OPEN', 'WON', 'LOST']).default('OPEN'),
});
const pipelineBody = z.object({
  name: z.string().trim().min(1).max(60),
  stages: z.array(stageInput).min(1).max(20),
});

const dealBody = z.object({
  pipelineId: z.number().int().positive(),
  stageId: z.number().int().positive().optional(),
  title: z.string().trim().min(1).max(120),
  value: z.coerce.number().min(0).max(999_999_999).default(0),
  contactId: optId,
  ownerId: optId,
  notes: z.string().max(4000).nullable().optional(),
});
const dealUpdate = dealBody.omit({ pipelineId: true, stageId: true }).partial();

const taskBody = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().max(4000).nullable().optional(),
  dueAt: z.coerce.date().nullable().optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'),
  assigneeId: optId,
  contactId: optId,
  dealId: optId,
});

const DEFAULT_STAGES = [
  { name: 'Novo', color: '#7c5cff', kind: 'OPEN' },
  { name: 'Qualificado', color: '#3b82f6', kind: 'OPEN' },
  { name: 'Proposta', color: '#f59e0b', kind: 'OPEN' },
  { name: 'Negociação', color: '#ec4899', kind: 'OPEN' },
  { name: 'Ganho', color: '#16a34a', kind: 'WON' },
  { name: 'Perdido', color: '#6b7280', kind: 'LOST' },
] as const;

export const dealInclude = {
  contact: { select: { id: true, name: true, number: true } },
  owner: { select: { id: true, name: true } },
  _count: { select: { tasks: { where: { done: false } } } },
} satisfies Prisma.DealInclude;

/** Confere que os vínculos opcionais pertencem à empresa. */
async function checkRefs(prisma: PrismaClient, tenantId: number, r: { contactId?: number | null; ownerId?: number | null; assigneeId?: number | null; dealId?: number | null }) {
  if (r.contactId && !(await prisma.contact.findFirst({ where: { id: r.contactId, tenantId } }))) throw notFound('Contato');
  for (const uid of [r.ownerId, r.assigneeId]) {
    if (uid && !(await prisma.user.findFirst({ where: { id: uid, tenantId } }))) throw notFound('Usuário');
  }
  if (r.dealId && !(await prisma.deal.findFirst({ where: { id: r.dealId, tenantId } }))) throw notFound('Oportunidade');
}

export async function ensureDefaultPipeline(prisma: PrismaClient, tenantId: number) {
  if (await prisma.pipeline.count({ where: { tenantId } })) return;
  await prisma.pipeline.create({
    data: { tenantId, name: 'Vendas', stages: { create: DEFAULT_STAGES.map((s, i) => ({ ...s, position: i })) } },
  });
}

/** Funis de vendas (Kanban), oportunidades e tarefas. */
export async function crmRoutes(app: FastifyInstance) {
  const { prisma } = app;
  app.addHook('preHandler', authenticate);
  const tid = (req: FastifyRequest) => req.user.tenantId;
  const emit = (tenantId: number, event: string, payload: unknown) => app.realtime.toTenant(tenantId, event, payload);

  const getPipeline = async (id: number, tenantId: number) => {
    const p = await prisma.pipeline.findFirst({ where: { id, tenantId }, include: { stages: { orderBy: { position: 'asc' } } } });
    if (!p) throw notFound('Funil');
    return p;
  };

  // ---------------- Funis ----------------
  app.get('/pipelines', async (req) => {
    await ensureDefaultPipeline(prisma, tid(req));
    const pipelines = await prisma.pipeline.findMany({
      where: { tenantId: tid(req) },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
      include: { stages: { orderBy: { position: 'asc' } } },
    });
    const sums = await prisma.deal.groupBy({ by: ['stageId'], where: { tenantId: tid(req) }, _count: true, _sum: { value: true } });
    return pipelines.map((p) => ({
      ...p,
      stages: p.stages.map((s) => {
        const g = sums.find((x) => x.stageId === s.id);
        return { ...s, dealCount: g?._count ?? 0, dealValue: Number(g?._sum.value ?? 0) };
      }),
    }));
  });

  app.post('/pipelines', { preHandler: atLeast('SUPERVISOR') }, async (req, reply) => {
    const data = pipelineBody.parse(req.body);
    const position = await prisma.pipeline.count({ where: { tenantId: tid(req) } });
    const p = await prisma.pipeline.create({
      data: { tenantId: tid(req), name: data.name, position, stages: { create: data.stages.map(({ id: _id, ...s }, i) => ({ ...s, position: i })) } },
      include: { stages: { orderBy: { position: 'asc' } } },
    });
    return reply.code(201).send(p);
  });

  app.put('/pipelines/:id', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const data = pipelineBody.parse(req.body);
    const current = await getPipeline(id, tid(req));
    const keep = new Set(data.stages.filter((s) => s.id).map((s) => s.id));
    if ([...keep].some((sid) => !current.stages.find((s) => s.id === sid))) throw badRequest('BAD_STAGE', 'Etapa não pertence a este funil');
    const removed = current.stages.filter((s) => !keep.has(s.id));
    if (removed.length && (await prisma.deal.count({ where: { stageId: { in: removed.map((s) => s.id) } } }))) {
      throw badRequest('STAGE_HAS_DEALS', 'Mova os cartões antes de excluir uma etapa que tem oportunidades');
    }
    await prisma.$transaction([
      prisma.pipelineStage.deleteMany({ where: { id: { in: removed.map((s) => s.id) } } }),
      prisma.pipeline.update({ where: { id }, data: { name: data.name } }),
      ...data.stages.map(({ id: sid, ...s }, i) =>
        sid ? prisma.pipelineStage.update({ where: { id: sid }, data: { ...s, position: i } }) : prisma.pipelineStage.create({ data: { ...s, position: i, pipelineId: id } }),
      ),
    ]);
    emit(tid(req), 'pipeline:update', { id });
    return getPipeline(id, tid(req));
  });

  app.delete('/pipelines/:id', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    await getPipeline(id, tid(req));
    if ((await prisma.pipeline.count({ where: { tenantId: tid(req) } })) <= 1) throw badRequest('LAST_PIPELINE', 'A empresa precisa ter pelo menos um funil');
    await prisma.pipeline.delete({ where: { id } });
    return reply.code(204).send();
  });

  // ---------------- Oportunidades ----------------
  app.get('/pipelines/:id/deals', async (req) => {
    const { id } = idParam.parse(req.params);
    const q = z.object({ ownerId: z.coerce.number().int().positive().optional(), search: z.string().trim().max(80).optional() }).parse(req.query);
    await getPipeline(id, tid(req));
    return prisma.deal.findMany({
      where: {
        pipelineId: id,
        tenantId: tid(req),
        ...(q.ownerId ? { ownerId: q.ownerId } : {}),
        ...(q.search ? { OR: [{ title: { contains: q.search, mode: 'insensitive' } }, { contact: { name: { contains: q.search, mode: 'insensitive' } } }] } : {}),
      },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
      include: dealInclude,
    });
  });

  app.post('/deals', async (req, reply) => {
    const data = dealBody.parse(req.body);
    const p = await getPipeline(data.pipelineId, tid(req));
    const stage = data.stageId ? p.stages.find((s) => s.id === data.stageId) : p.stages[0];
    if (!stage) throw badRequest('BAD_STAGE', 'Etapa não pertence a este funil');
    await checkRefs(prisma, tid(req), data);
    const last = await prisma.deal.findFirst({ where: { stageId: stage.id }, orderBy: { position: 'desc' } });
    const deal = await prisma.deal.create({
      data: {
        ...data,
        stageId: stage.id,
        tenantId: tid(req),
        ownerId: data.ownerId === undefined ? req.user.sub : data.ownerId,
        position: (last?.position ?? 0) + 1,
        closedAt: stage.kind === 'OPEN' ? null : new Date(),
      },
      include: dealInclude,
    });
    emit(tid(req), 'deal:update', deal);
    return reply.code(201).send(deal);
  });

  const getDeal = async (id: number, tenantId: number) => {
    const d = await prisma.deal.findFirst({ where: { id, tenantId } });
    if (!d) throw notFound('Oportunidade');
    return d;
  };

  app.get('/deals/:id', async (req) => {
    const { id } = idParam.parse(req.params);
    await getDeal(id, tid(req));
    return prisma.deal.findUniqueOrThrow({
      where: { id },
      include: { ...dealInclude, stage: true, tasks: { orderBy: [{ done: 'asc' }, { dueAt: 'asc' }], include: { assignee: { select: { id: true, name: true } } } } },
    });
  });

  app.put('/deals/:id', async (req) => {
    const { id } = idParam.parse(req.params);
    const data = dealUpdate.parse(req.body);
    await getDeal(id, tid(req));
    await checkRefs(prisma, tid(req), data);
    const deal = await prisma.deal.update({ where: { id }, data, include: dealInclude });
    emit(tid(req), 'deal:update', deal);
    return deal;
  });

  /** Arrastar o cartão: muda de etapa e/ou de posição. */
  app.post('/deals/:id/move', async (req) => {
    const { id } = idParam.parse(req.params);
    const { stageId, position } = z.object({ stageId: z.number().int().positive(), position: z.number().optional() }).parse(req.body);
    const deal = await getDeal(id, tid(req));
    const stage = await prisma.pipelineStage.findFirst({ where: { id: stageId, pipelineId: deal.pipelineId } });
    if (!stage) throw badRequest('BAD_STAGE', 'Etapa não pertence a este funil');
    let pos = position;
    if (pos === undefined) {
      const last = await prisma.deal.findFirst({ where: { stageId }, orderBy: { position: 'desc' } });
      pos = (last?.position ?? 0) + 1;
    }
    const closedAt = stage.kind === 'OPEN' ? null : deal.stageId === stageId && deal.closedAt ? deal.closedAt : new Date();
    const moved = await prisma.deal.update({ where: { id }, data: { stageId, position: pos, closedAt }, include: dealInclude });
    emit(tid(req), 'deal:update', moved);
    return moved;
  });

  app.delete('/deals/:id', async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const deal = await getDeal(id, tid(req));
    if (req.user.role === 'AGENT' && deal.ownerId !== req.user.sub) throw new AppError(403, 'FORBIDDEN', 'Só o responsável ou um supervisor pode excluir');
    await prisma.deal.delete({ where: { id } });
    emit(tid(req), 'deal:delete', { id, pipelineId: deal.pipelineId });
    return reply.code(204).send();
  });

  // ---------------- Tarefas ----------------
  const taskInclude = {
    assignee: { select: { id: true, name: true } },
    contact: { select: { id: true, name: true, number: true } },
    deal: { select: { id: true, title: true } },
  } satisfies Prisma.TaskInclude;

  /** Atendente vê o que é dele (atribuído ou criado por ele); supervisor vê tudo. */
  const visible = (req: FastifyRequest): Prisma.TaskWhereInput =>
    req.user.role === 'AGENT' ? { OR: [{ assigneeId: req.user.sub }, { createdById: req.user.sub }] } : {};

  app.get('/tasks', async (req) => {
    const q = z
      .object({
        status: z.enum(['open', 'done', 'overdue', 'today']).default('open'),
        assigneeId: z.coerce.number().int().positive().optional(),
        mine: z.coerce.boolean().optional(),
      })
      .parse(req.query);
    const now = new Date();
    const endToday = new Date(now);
    endToday.setHours(23, 59, 59, 999);
    const byStatus: Record<typeof q.status, Prisma.TaskWhereInput> = {
      open: { done: false },
      done: { done: true },
      overdue: { done: false, dueAt: { lt: now } },
      today: { done: false, dueAt: { lte: endToday } },
    };
    return prisma.task.findMany({
      where: {
        tenantId: tid(req),
        AND: [visible(req), byStatus[q.status], q.mine ? { assigneeId: req.user.sub } : q.assigneeId ? { assigneeId: q.assigneeId } : {}],
      },
      orderBy: q.status === 'done' ? [{ doneAt: 'desc' }] : [{ dueAt: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
      take: 300,
      include: taskInclude,
    });
  });

  app.post('/tasks', async (req, reply) => {
    const data = taskBody.parse(req.body);
    await checkRefs(prisma, tid(req), data);
    const t = await prisma.task.create({
      data: { ...data, tenantId: tid(req), createdById: req.user.sub, assigneeId: data.assigneeId === undefined ? req.user.sub : data.assigneeId },
      include: taskInclude,
    });
    return reply.code(201).send(t);
  });

  const getTask = async (req: FastifyRequest, id: number) => {
    const t = await prisma.task.findFirst({ where: { id, tenantId: tid(req), AND: [visible(req)] } });
    if (!t) throw notFound('Tarefa');
    return t;
  };

  app.put('/tasks/:id', async (req) => {
    const { id } = idParam.parse(req.params);
    const data = taskBody.partial().parse(req.body);
    await getTask(req, id);
    await checkRefs(prisma, tid(req), data);
    return prisma.task.update({ where: { id }, data, include: taskInclude });
  });

  app.post('/tasks/:id/toggle', async (req) => {
    const { id } = idParam.parse(req.params);
    const t = await getTask(req, id);
    return prisma.task.update({ where: { id }, data: { done: !t.done, doneAt: t.done ? null : new Date() }, include: taskInclude });
  });

  app.delete('/tasks/:id', async (req, reply) => {
    const { id } = idParam.parse(req.params);
    await getTask(req, id);
    await prisma.task.delete({ where: { id } });
    return reply.code(204).send();
  });
}
