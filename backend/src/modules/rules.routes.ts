import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { atLeast, authenticate } from '../auth/guards.js';
import { badRequest, notFound } from '../errors.js';
import { ruleActionsSchema, type RuleActions } from '../services/rules.js';

const ruleBody = z.object({
  name: z.string().trim().min(1).max(80),
  isActive: z.boolean().default(true),
  keywords: z.array(z.string().trim().min(1).max(80)).min(1, 'Informe pelo menos uma palavra-chave').max(50),
  matchMode: z.enum(['any', 'all']).default('any'),
  onlyNewTicket: z.boolean().default(false),
  actions: ruleActionsSchema,
  priority: z.number().int().min(0).max(1000).default(0),
  stopProcessing: z.boolean().default(false),
});
const idParam = z.object({ id: z.coerce.number().int().positive() });

/** Regras de automação por palavra-chave e o histórico de execuções. */
export async function ruleRoutes(app: FastifyInstance) {
  const { prisma } = app;
  app.addHook('preHandler', authenticate);

  async function checkRefs(req: FastifyRequest, a: RuleActions) {
    if (a.queueId && !(await prisma.queue.findFirst({ where: { id: a.queueId, tenantId: req.user.tenantId } }))) {
      throw badRequest('INVALID_RULE', 'A fila escolhida não existe');
    }
    if (a.tagIds?.length) {
      const n = await prisma.tag.count({ where: { id: { in: a.tagIds }, tenantId: req.user.tenantId } });
      if (n !== new Set(a.tagIds).size) throw badRequest('INVALID_RULE', 'Alguma etiqueta escolhida não existe');
    }
  }
  async function own(req: FastifyRequest, id: number) {
    const r = await prisma.automationRule.findFirst({ where: { id, tenantId: req.user.tenantId } });
    if (!r) throw notFound('Regra');
    return r;
  }

  app.get('/automation-rules', { preHandler: atLeast('SUPERVISOR') }, async (req) =>
    prisma.automationRule.findMany({
      where: { tenantId: req.user.tenantId },
      orderBy: [{ priority: 'desc' }, { id: 'asc' }],
      include: { _count: { select: { logs: true } } },
    }),
  );

  app.post('/automation-rules', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
    const data = ruleBody.parse(req.body);
    await checkRefs(req, data.actions);
    return reply.code(201).send(await prisma.automationRule.create({ data: { ...data, tenantId: req.user.tenantId } }));
  });

  app.put('/automation-rules/:id', { preHandler: atLeast('ADMIN') }, async (req) => {
    const { id } = idParam.parse(req.params);
    await own(req, id);
    const data = ruleBody.partial().parse(req.body);
    if (data.actions) await checkRefs(req, data.actions);
    return prisma.automationRule.update({ where: { id }, data });
  });

  app.delete('/automation-rules/:id', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    await own(req, id);
    await prisma.automationRule.delete({ where: { id } });
    return reply.code(204).send();
  });

  app.get('/automation-logs', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
    const { take } = z.object({ take: z.coerce.number().int().min(1).max(200).default(100) }).parse(req.query);
    return prisma.automationLog.findMany({
      where: { tenantId: req.user.tenantId },
      orderBy: { id: 'desc' },
      take,
      include: { rule: { select: { id: true, name: true } } },
    });
  });
}
