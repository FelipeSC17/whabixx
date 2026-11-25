import type { Prisma, Ticket } from '@prisma/client';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../auth/guards.js';
import { badRequest, forbidden, notFound } from '../errors.js';
import { ticketInclude } from '../services/tickets.js';
import { sendAndStore } from '../services/outbound.js';
import { getTenantSettings } from '../services/settings.js';
import { autoAssign } from '../services/automation.js';

/** Um humano assumiu: o chatbot para de responder. */
const stopBot = { botFlowId: null, botNodeId: null, botRetries: 0 } as const;

const listQuery = z.object({
  status: z.enum(['PENDING', 'OPEN', 'CLOSED']).default('OPEN'),
  search: z.string().trim().max(80).optional(),
  take: z.coerce.number().int().min(1).max(100).default(50),
  tagId: z.coerce.number().int().positive().optional(),
});
const idParam = z.object({ id: z.coerce.number().int().positive() });
const msgQuery = z.object({
  beforeId: z.coerce.number().int().positive().optional(),
  take: z.coerce.number().int().min(1).max(200).default(60),
});
const sendBody = z.object({ body: z.string().trim().min(1).max(4096) });
const transferBody = z
  .object({ userId: z.number().int().positive().nullable().optional(), queueId: z.number().int().positive().nullable().optional() })
  .refine((b) => b.userId !== undefined || b.queueId !== undefined, 'Informe para quem transferir');
const closeBody = z.object({ reason: z.string().trim().max(200).optional() });

const isManager = (req: FastifyRequest) => req.user.role !== 'AGENT';

export async function ticketRoutes(app: FastifyInstance) {
  const { prisma } = app;
  app.addHook('preHandler', authenticate);

  const emit = (t: Ticket & object) => app.realtime.toTenant(t.tenantId, 'ticket:update', t);

  async function myQueueIds(userId: number) {
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { queues: { select: { id: true } } } });
    return (u?.queues ?? []).map((q) => q.id);
  }

  /** O que um atendente enxerga; supervisores e admins veem tudo da empresa. */
  async function visibility(req: FastifyRequest, status: 'PENDING' | 'OPEN' | 'CLOSED'): Promise<Prisma.TicketWhereInput> {
    const base: Prisma.TicketWhereInput = { tenantId: req.user.tenantId, status };
    if (isManager(req)) return base;
    if (status === 'PENDING') {
      return { ...base, OR: [{ queueId: null }, { queueId: { in: await myQueueIds(req.user.sub) } }] };
    }
    return { ...base, userId: req.user.sub };
  }

  async function load(req: FastifyRequest, id: number) {
    const t = await prisma.ticket.findFirst({ where: { id, tenantId: req.user.tenantId }, include: ticketInclude });
    if (!t) throw notFound('Atendimento');
    return t;
  }

  /** Pode agir no ticket: gestor, dono do ticket, ou ticket aguardando visível para o atendente. */
  async function assertCanAct(req: FastifyRequest, t: Ticket) {
    if (isManager(req) || t.userId === req.user.sub) return;
    if (t.status === 'PENDING' && (t.queueId === null || (await myQueueIds(req.user.sub)).includes(t.queueId))) return;
    throw forbidden('Este atendimento está com outro atendente');
  }

  async function update(id: number, data: Prisma.TicketUncheckedUpdateInput) {
    const t = await prisma.ticket.update({ where: { id }, data, include: ticketInclude });
    emit(t);
    return t;
  }

  app.get('/tickets', async (req) => {
    const q = listQuery.parse(req.query);
    const where = await visibility(req, q.status);
    if (q.tagId) where.AND = [{ contact: { tags: { some: { id: q.tagId } } } }];
    if (q.search) {
      where.contact = { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { number: { contains: q.search.replace(/\D/g, '') || q.search } }] };
    }
    return prisma.ticket.findMany({ where, include: ticketInclude, orderBy: { lastMessageAt: 'desc' }, take: q.take });
  });

  app.get('/tickets/counts', async (req) => {
    const [PENDING, OPEN] = await Promise.all([
      prisma.ticket.count({ where: await visibility(req, 'PENDING') }),
      prisma.ticket.count({ where: await visibility(req, 'OPEN') }),
    ]);
    return { PENDING, OPEN };
  });

  app.get('/tickets/:id', async (req) => load(req, idParam.parse(req.params).id));

  app.get('/tickets/:id/messages', async (req) => {
    const { id } = idParam.parse(req.params);
    const q = msgQuery.parse(req.query);
    await load(req, id);
    const page = await prisma.message.findMany({
      where: { ticketId: id, ...(q.beforeId ? { id: { lt: q.beforeId } } : {}) },
      orderBy: { id: 'desc' },
      take: q.take,
    });
    return page.reverse();
  });

  app.post('/tickets/:id/messages', async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const { body } = sendBody.parse(req.body);
    const t = await load(req, id);
    if (t.status === 'CLOSED') throw badRequest('TICKET_CLOSED', 'Atendimento encerrado. Reabra para responder.');
    await assertCanAct(req, t);
    const conn = t.connectionId ? await prisma.connection.findUnique({ where: { id: t.connectionId } }) : null;
    if (!conn) throw badRequest('NO_CONNECTION', 'Este atendimento não tem conexão de WhatsApp. Escolha uma conexão.');
    if (conn.status !== 'CONNECTED') {
      throw badRequest('CONNECTION_OFFLINE', `A conexão "${conn.name}" não está conectada ao WhatsApp. Conecte em Conexões e tente de novo.`);
    }
    const me = await prisma.user.findUniqueOrThrow({ where: { id: req.user.sub }, select: { name: true } });
    const message = await sendAndStore(app, conn, { ticketId: t.id, number: t.contact.number, body, userId: req.user.sub, senderName: me.name });
    // Responder um atendimento aguardando já o assume.
    await update(t.id, {
      lastMessage: body.length > 120 ? `${body.slice(0, 117)}...` : body,
      lastMessageAt: message.createdAt,
      unreadCount: 0,
      ...stopBot,
      ...(t.status === 'PENDING' || !t.userId ? { status: 'OPEN', userId: req.user.sub } : {}),
    });
    return reply.code(201).send(message);
  });

  app.post('/tickets/:id/accept', async (req) => {
    const { id } = idParam.parse(req.params);
    const t = await load(req, id);
    if (t.status === 'CLOSED') throw badRequest('TICKET_CLOSED', 'Atendimento encerrado');
    await assertCanAct(req, t);
    return update(id, { ...stopBot, status: 'OPEN', userId: req.user.sub, unreadCount: 0 });
  });

  app.post('/tickets/:id/read', async (req) => {
    const { id } = idParam.parse(req.params);
    await load(req, id);
    return update(id, { unreadCount: 0 });
  });

  app.post('/tickets/:id/transfer', async (req) => {
    const { id } = idParam.parse(req.params);
    const body = transferBody.parse(req.body);
    const t = await load(req, id);
    await assertCanAct(req, t);
    if (body.userId) {
      const u = await prisma.user.findFirst({ where: { id: body.userId, tenantId: req.user.tenantId, isActive: true } });
      if (!u) throw notFound('Usuário');
    }
    if (body.queueId && !(await prisma.queue.findFirst({ where: { id: body.queueId, tenantId: req.user.tenantId } }))) {
      throw notFound('Fila');
    }
    return update(id, {
      ...(body.queueId !== undefined ? { queueId: body.queueId } : {}),
      userId: body.userId ?? null,
      status: body.userId ? 'OPEN' : 'PENDING',
      ...stopBot,
    }).then(async (t) => {
      if (t.status === 'PENDING') {
        await autoAssign(app, t.id);
        return load(req, t.id);
      }
      return t;
    });
  });

  app.post('/tickets/:id/close', async (req) => {
    const { id } = idParam.parse(req.params);
    const { reason } = closeBody.parse(req.body);
    const t = await load(req, id);
    await assertCanAct(req, t);
    if (t.status === 'CLOSED') throw badRequest('TICKET_CLOSED', 'Atendimento já encerrado');
    const settings = await getTenantSettings(prisma, t.tenantId);
    if (settings.requireCloseReason && !reason) {
      throw badRequest('CLOSE_REASON_REQUIRED', 'Escolha o motivo do encerramento');
    }
    let ratingRequestedAt: Date | null = null;
    const conn = t.connectionId ? await prisma.connection.findUnique({ where: { id: t.connectionId } }) : null;
    if (settings.ratingEnabled && conn?.status === 'CONNECTED') {
      try {
        await sendAndStore(app, conn, { ticketId: t.id, number: t.contact.number, body: settings.ratingMessage, senderName: 'Sistema' });
        ratingRequestedAt = new Date();
      } catch (e) {
        // Encerrar não pode falhar porque o pedido de avaliação não saiu.
        req.log.warn({ err: e, ticketId: t.id }, 'falha ao enviar pedido de avaliação');
      }
    }
    return update(id, { status: 'CLOSED', closedAt: new Date(), closeReason: reason ?? null, unreadCount: 0, ratingRequestedAt });
  });

  app.post('/tickets/:id/reopen', async (req) => {
    const { id } = idParam.parse(req.params);
    const t = await load(req, id);
    if (t.status !== 'CLOSED') throw badRequest('NOT_CLOSED', 'O atendimento não está encerrado');
    if (!isManager(req) && t.userId !== req.user.sub) throw forbidden();
    const open = await prisma.ticket.findFirst({ where: { contactId: t.contactId, status: { in: ['PENDING', 'OPEN'] } } });
    if (open) throw badRequest('ALREADY_OPEN', 'Este contato já tem um atendimento aberto');
    return update(id, { status: 'OPEN', userId: req.user.sub, closedAt: null, closeReason: null });
  });
}
