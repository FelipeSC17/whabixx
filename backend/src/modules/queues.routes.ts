import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { atLeast, authenticate } from '../auth/guards.js';
import { AppError, notFound } from '../errors.js';

const queueBody = z.object({
  name: z.string().trim().min(1).max(60),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Cor no formato #RRGGBB').default('#6d4df2'),
});
const replyBody = z.object({
  shortcut: z.string().trim().min(1).max(30).transform((s) => s.replace(/^\//, '').toLowerCase()),
  message: z.string().trim().min(1).max(4096),
});
const idParam = z.object({ id: z.coerce.number().int().positive() });
const usersBody = z.object({ userIds: z.array(z.number().int().positive()).max(500) });

const isUnique = (e: unknown) => (e as { code?: string })?.code === 'P2002';

/** Filas de atendimento e respostas rápidas. */
export async function queueRoutes(app: FastifyInstance) {
  const { prisma } = app;
  app.addHook('preHandler', authenticate);

  // ---------------- Filas ----------------
  app.get('/queues', async (req) =>
    prisma.queue.findMany({
      where: { tenantId: req.user.tenantId },
      orderBy: { name: 'asc' },
      include: { users: { select: { id: true, name: true } } },
    }),
  );

  app.post('/queues', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
    const data = queueBody.parse(req.body);
    try {
      return reply.code(201).send(await prisma.queue.create({ data: { ...data, tenantId: req.user.tenantId } }));
    } catch (e) {
      if (isUnique(e)) throw new AppError(409, 'QUEUE_EXISTS', 'Já existe uma fila com esse nome');
      throw e;
    }
  });

  app.put('/queues/:id', { preHandler: atLeast('ADMIN') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const data = queueBody.partial().parse(req.body);
    if (!(await prisma.queue.findFirst({ where: { id, tenantId: req.user.tenantId } }))) throw notFound('Fila');
    try {
      return await prisma.queue.update({ where: { id }, data });
    } catch (e) {
      if (isUnique(e)) throw new AppError(409, 'QUEUE_EXISTS', 'Já existe uma fila com esse nome');
      throw e;
    }
  });

  app.put('/queues/:id/users', { preHandler: atLeast('ADMIN') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { userIds } = usersBody.parse(req.body);
    if (!(await prisma.queue.findFirst({ where: { id, tenantId: req.user.tenantId } }))) throw notFound('Fila');
    const valid = await prisma.user.findMany({ where: { id: { in: userIds }, tenantId: req.user.tenantId }, select: { id: true } });
    return prisma.queue.update({
      where: { id },
      data: { users: { set: valid.map((u) => ({ id: u.id })) } },
      include: { users: { select: { id: true, name: true } } },
    });
  });

  app.delete('/queues/:id', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!(await prisma.queue.findFirst({ where: { id, tenantId: req.user.tenantId } }))) throw notFound('Fila');
    await prisma.queue.delete({ where: { id } });
    return reply.code(204).send();
  });

  // ---------------- Respostas rápidas ----------------
  app.get('/quick-replies', async (req) =>
    prisma.quickReply.findMany({ where: { tenantId: req.user.tenantId }, orderBy: { shortcut: 'asc' } }),
  );

  app.post('/quick-replies', { preHandler: atLeast('SUPERVISOR') }, async (req, reply) => {
    const data = replyBody.parse(req.body);
    try {
      return reply.code(201).send(await prisma.quickReply.create({ data: { ...data, tenantId: req.user.tenantId } }));
    } catch (e) {
      if (isUnique(e)) throw new AppError(409, 'SHORTCUT_EXISTS', 'Já existe uma resposta com esse atalho');
      throw e;
    }
  });

  app.put('/quick-replies/:id', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const data = replyBody.partial().parse(req.body);
    if (!(await prisma.quickReply.findFirst({ where: { id, tenantId: req.user.tenantId } }))) throw notFound('Resposta rápida');
    try {
      return await prisma.quickReply.update({ where: { id }, data });
    } catch (e) {
      if (isUnique(e)) throw new AppError(409, 'SHORTCUT_EXISTS', 'Já existe uma resposta com esse atalho');
      throw e;
    }
  });

  app.delete('/quick-replies/:id', { preHandler: atLeast('SUPERVISOR') }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!(await prisma.quickReply.findFirst({ where: { id, tenantId: req.user.tenantId } }))) throw notFound('Resposta rápida');
    await prisma.quickReply.delete({ where: { id } });
    return reply.code(204).send();
  });
}
