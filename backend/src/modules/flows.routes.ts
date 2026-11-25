import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { atLeast, authenticate } from '../auth/guards.js';
import { AppError, badRequest, notFound } from '../errors.js';
import { flowErrors, flowSchema, type BotNode } from '../services/bot.js';

const idParam = z.object({ id: z.coerce.number().int().positive() });
const isUnique = (e: unknown) => (e as { code?: string })?.code === 'P2002';

/** Fluxos de chatbot. */
export async function flowRoutes(app: FastifyInstance) {
  const { prisma } = app;
  app.addHook('preHandler', authenticate);

  /** Valida ligações do fluxo e se filas/atendentes citados são da empresa. */
  async function validate(req: FastifyRequest, nodes: BotNode[], startNodeId: string) {
    const errors = flowErrors({ startNodeId, nodes });
    const queueIds = nodes.flatMap((n) => (n.type === 'transfer' && n.queueId ? [n.queueId] : []));
    const userIds = nodes.flatMap((n) => (n.type === 'transfer' && n.userId ? [n.userId] : []));
    if (queueIds.length) {
      const found = await prisma.queue.count({ where: { id: { in: queueIds }, tenantId: req.user.tenantId } });
      if (found !== new Set(queueIds).size) errors.push('Alguma fila escolhida não existe mais');
    }
    if (userIds.length) {
      const found = await prisma.user.count({ where: { id: { in: userIds }, tenantId: req.user.tenantId } });
      if (found !== new Set(userIds).size) errors.push('Algum atendente escolhido não existe mais');
    }
    if (errors.length) throw badRequest('INVALID_FLOW', errors.join('; '));
  }

  async function own(req: FastifyRequest, id: number) {
    const f = await prisma.chatFlow.findFirst({ where: { id, tenantId: req.user.tenantId } });
    if (!f) throw notFound('Chatbot');
    return f;
  }

  app.get('/chat-flows', { preHandler: atLeast('SUPERVISOR') }, async (req) =>
    prisma.chatFlow.findMany({
      where: { tenantId: req.user.tenantId },
      orderBy: { name: 'asc' },
      include: { connections: { select: { id: true, name: true } } },
    }),
  );

  app.get('/chat-flows/:id', { preHandler: atLeast('SUPERVISOR') }, async (req) => own(req, idParam.parse(req.params).id));

  app.post('/chat-flows', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
    const data = flowSchema.parse(req.body);
    await validate(req, data.nodes, data.startNodeId);
    try {
      return reply.code(201).send(await prisma.chatFlow.create({ data: { ...data, tenantId: req.user.tenantId } }));
    } catch (e) {
      if (isUnique(e)) throw new AppError(409, 'ALREADY_EXISTS', 'Já existe um chatbot com esse nome');
      throw e;
    }
  });

  app.put('/chat-flows/:id', { preHandler: atLeast('ADMIN') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const current = await own(req, id);
    const data = flowSchema.partial().parse(req.body);
    const nodes = (data.nodes ?? current.nodes) as BotNode[];
    await validate(req, nodes, data.startNodeId ?? current.startNodeId);
    try {
      return await prisma.chatFlow.update({ where: { id }, data });
    } catch (e) {
      if (isUnique(e)) throw new AppError(409, 'ALREADY_EXISTS', 'Já existe um chatbot com esse nome');
      throw e;
    }
  });

  app.delete('/chat-flows/:id', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    await own(req, id);
    // Conversas em andamento com este bot passam para atendimento humano.
    await prisma.ticket.updateMany({ where: { botFlowId: id }, data: { botFlowId: null, botNodeId: null, botRetries: 0 } });
    await prisma.chatFlow.delete({ where: { id } });
    return reply.code(204).send();
  });
}
