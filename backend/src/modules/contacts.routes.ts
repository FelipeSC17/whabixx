import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { atLeast, authenticate } from '../auth/guards.js';
import { AppError, badRequest, notFound } from '../errors.js';
import { ticketInclude } from '../services/tickets.js';

const number = z
  .string()
  .transform((v) => v.replace(/\D/g, ''))
  .refine((v) => v.length >= 10 && v.length <= 15, 'Número com DDI e DDD, só dígitos (ex.: 5511999990000)');
const body = z.object({
  name: z.string().trim().min(1).max(120),
  number,
  email: z.string().email().optional().or(z.literal('').transform(() => undefined)),
  notes: z.string().max(2000).optional(),
});
const listQuery = z.object({
  search: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(30),
});
const idParam = z.object({ id: z.coerce.number().int().positive() });
const startBody = z.object({ connectionId: z.number().int().positive().optional() });

export async function contactRoutes(app: FastifyInstance) {
  const { prisma } = app;
  app.addHook('preHandler', authenticate);

  async function own(tenantId: number, id: number) {
    const c = await prisma.contact.findFirst({ where: { id, tenantId } });
    if (!c) throw notFound('Contato');
    return c;
  }

  app.get('/contacts', async (req) => {
    const q = listQuery.parse(req.query);
    const digits = q.search?.replace(/\D/g, '');
    const where = {
      tenantId: req.user.tenantId,
      ...(q.search
        ? { OR: [{ name: { contains: q.search, mode: 'insensitive' as const } }, ...(digits ? [{ number: { contains: digits } }] : [])] }
        : {}),
    };
    const [items, total] = await Promise.all([
      prisma.contact.findMany({ where, orderBy: { name: 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { tags: true } }),
      prisma.contact.count({ where }),
    ]);
    return { items, total, page: q.page, pageSize: q.pageSize };
  });

  app.post('/contacts', async (req, reply) => {
    const data = body.parse(req.body);
    const exists = await prisma.contact.findUnique({ where: { tenantId_number: { tenantId: req.user.tenantId, number: data.number } } });
    if (exists) throw new AppError(409, 'CONTACT_EXISTS', `Já existe um contato com esse número (${exists.name})`);
    return reply.code(201).send(await prisma.contact.create({ data: { ...data, tenantId: req.user.tenantId } }));
  });

  app.put('/contacts/:id', async (req) => {
    const { id } = idParam.parse(req.params);
    const data = body.partial().parse(req.body);
    await own(req.user.tenantId, id);
    if (data.number) {
      const other = await prisma.contact.findUnique({ where: { tenantId_number: { tenantId: req.user.tenantId, number: data.number } } });
      if (other && other.id !== id) throw new AppError(409, 'CONTACT_EXISTS', `Já existe um contato com esse número (${other.name})`);
    }
    return prisma.contact.update({ where: { id }, data });
  });

  app.delete('/contacts/:id', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    await own(req.user.tenantId, id);
    await prisma.contact.delete({ where: { id } });
    return reply.code(204).send();
  });

  /** Abre (ou retoma) uma conversa com o contato, já com o usuário atual. */
  app.post('/contacts/:id/start', async (req) => {
    const { id } = idParam.parse(req.params);
    const { connectionId } = startBody.parse(req.body ?? {});
    const contact = await own(req.user.tenantId, id);
    const open = await prisma.ticket.findFirst({
      where: { contactId: contact.id, status: { in: ['PENDING', 'OPEN'] } },
      include: ticketInclude,
    });
    if (open) return open;
    const conn = connectionId
      ? await prisma.connection.findFirst({ where: { id: connectionId, tenantId: req.user.tenantId } })
      : await prisma.connection.findFirst({ where: { tenantId: req.user.tenantId }, orderBy: [{ isDefault: 'desc' }, { id: 'asc' }] });
    if (!conn) throw badRequest('NO_CONNECTION', 'Cadastre uma conexão de WhatsApp antes de iniciar conversas');
    const t = await prisma.ticket.create({
      data: { tenantId: req.user.tenantId, contactId: contact.id, connectionId: conn.id, status: 'OPEN', userId: req.user.sub, origin: 'ACTIVE' },
      include: ticketInclude,
    });
    app.realtime.toTenant(t.tenantId, 'ticket:update', t);
    return t;
  });
}
