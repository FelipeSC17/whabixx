import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { atLeast, authenticate } from '../auth/guards.js';
import { badRequest, notFound } from '../errors.js';

const idParam = z.object({ id: z.coerce.number().int().positive() });

const scheduledBody = z.object({
  contactId: z.number().int().positive(),
  body: z.string().trim().min(1).max(4096),
  sendAt: z.coerce.date(),
  connectionId: z.number().int().positive().optional(),
});

const campaignBody = z
  .object({
    name: z.string().trim().min(1).max(80),
    connectionId: z.number().int().positive(),
    message: z.string().trim().min(1).max(4096),
    tagIds: z.array(z.number().int().positive()).max(50).default([]),
    contactIds: z.array(z.number().int().positive()).max(10000).default([]),
    startAt: z.coerce.date().nullable().optional(),
    delayMinSec: z.number().int().min(5).max(3600).default(20),
    delayMaxSec: z.number().int().min(5).max(3600).default(60),
  })
  .refine((b) => b.delayMaxSec >= b.delayMinSec, 'O intervalo máximo precisa ser maior ou igual ao mínimo');

/** Mensagens agendadas e campanhas de disparo. */
export async function campaignRoutes(app: FastifyInstance) {
  const { prisma } = app;
  app.addHook('preHandler', authenticate);

  // ---------------- Mensagens agendadas ----------------
  app.get('/scheduled-messages', async (req) => {
    const { status } = z.object({ status: z.enum(['PENDING', 'SENT', 'FAILED', 'CANCELED']).optional() }).parse(req.query);
    return prisma.scheduledMessage.findMany({
      where: { tenantId: req.user.tenantId, ...(status ? { status } : {}) },
      orderBy: { sendAt: status === 'PENDING' ? 'asc' : 'desc' },
      take: 200,
      include: { contact: { select: { id: true, name: true, number: true } } },
    });
  });

  app.post('/scheduled-messages', async (req, reply) => {
    const data = scheduledBody.parse(req.body);
    if (data.sendAt.getTime() < Date.now() - 60_000) throw badRequest('PAST_DATE', 'Escolha uma data e hora no futuro');
    if (!(await prisma.contact.findFirst({ where: { id: data.contactId, tenantId: req.user.tenantId } }))) throw notFound('Contato');
    if (data.connectionId && !(await prisma.connection.findFirst({ where: { id: data.connectionId, tenantId: req.user.tenantId } }))) {
      throw notFound('Conexão');
    }
    const m = await prisma.scheduledMessage.create({
      data: { ...data, tenantId: req.user.tenantId, createdById: req.user.sub },
      include: { contact: { select: { id: true, name: true, number: true } } },
    });
    return reply.code(201).send(m);
  });

  app.post('/scheduled-messages/:id/cancel', async (req) => {
    const { id } = idParam.parse(req.params);
    const m = await prisma.scheduledMessage.findFirst({ where: { id, tenantId: req.user.tenantId } });
    if (!m) throw notFound('Agendamento');
    if (m.status !== 'PENDING') throw badRequest('NOT_PENDING', 'Só dá para cancelar agendamentos que ainda não saíram');
    return prisma.scheduledMessage.update({ where: { id }, data: { status: 'CANCELED' } });
  });

  // ---------------- Campanhas ----------------
  async function withCounts(id: number) {
    const c = await prisma.campaign.findUniqueOrThrow({ where: { id } });
    const groups = await prisma.campaignContact.groupBy({ by: ['status'], where: { campaignId: id }, _count: true });
    const n = (s: string) => groups.find((g) => g.status === s)?._count ?? 0;
    const conn = await prisma.connection.findUnique({ where: { id: c.connectionId }, select: { id: true, name: true, status: true } });
    return { ...c, connection: conn, total: groups.reduce((a, g) => a + g._count, 0), sent: n('SENT'), failed: n('FAILED'), pending: n('PENDING') };
  }
  async function own(req: FastifyRequest, id: number) {
    const c = await prisma.campaign.findFirst({ where: { id, tenantId: req.user.tenantId } });
    if (!c) throw notFound('Campanha');
    return c;
  }

  app.get('/campaigns', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
    const list = await prisma.campaign.findMany({ where: { tenantId: req.user.tenantId }, orderBy: { id: 'desc' }, take: 100 });
    return Promise.all(list.map((c) => withCounts(c.id)));
  });

  app.get('/campaigns/:id', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
    const { id } = idParam.parse(req.params);
    await own(req, id);
    const contacts = await prisma.campaignContact.findMany({
      where: { campaignId: id },
      orderBy: { id: 'asc' },
      take: 500,
      include: { contact: { select: { name: true, number: true } } },
    });
    return { ...(await withCounts(id)), contacts };
  });

  app.post('/campaigns', { preHandler: atLeast('SUPERVISOR') }, async (req, reply) => {
    const data = campaignBody.parse(req.body);
    const tenantId = req.user.tenantId;
    const conn = await prisma.connection.findFirst({ where: { id: data.connectionId, tenantId } });
    if (!conn) throw notFound('Conexão');
    if (!['WUZAPI', 'EVOLUTION'].includes(conn.provider)) {
      throw badRequest('NOT_WHATSAPP', conn.provider === 'WHATSAPP_CLOUD' ? 'No WhatsApp Oficial, disparos precisam de modelo aprovado: use uma conexão WuzAPI/Evolution ou envie modelos pelo atendimento.' : 'Campanhas são enviadas por uma conexão de WhatsApp');
    }
    const contacts = await prisma.contact.findMany({
      where: {
        tenantId,
        // Só contatos de WhatsApp (os do Telegram e do chat do site não recebem disparos).
        NOT: ['tg:', 'web:', 'ig:', 'fb:', 'em:'].map((p) => ({ number: { startsWith: p } })),
        OR: [
          ...(data.tagIds.length ? [{ tags: { some: { id: { in: data.tagIds }, tenantId } } }] : []),
          ...(data.contactIds.length ? [{ id: { in: data.contactIds } }] : []),
        ],
      },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    if (!data.tagIds.length && !data.contactIds.length) throw badRequest('NO_AUDIENCE', 'Escolha etiquetas ou contatos para a campanha');
    if (!contacts.length) throw badRequest('NO_AUDIENCE', 'Nenhum contato encontrado para esse público');
    const c = await prisma.campaign.create({
      data: {
        tenantId,
        name: data.name,
        connectionId: data.connectionId,
        message: data.message,
        startAt: data.startAt ?? null,
        delayMinSec: data.delayMinSec,
        delayMaxSec: data.delayMaxSec,
        createdById: req.user.sub,
        contacts: { create: contacts.map((x) => ({ contactId: x.id })) },
      },
    });
    return reply.code(201).send(await withCounts(c.id));
  });

  app.post('/campaigns/:id/start', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const c = await own(req, id);
    if (!['DRAFT', 'PAUSED'].includes(c.status)) throw badRequest('INVALID_STATUS', 'Esta campanha não pode ser iniciada agora');
    const conn = await prisma.connection.findUnique({ where: { id: c.connectionId } });
    if (conn?.status !== 'CONNECTED') {
      throw badRequest('CONNECTION_OFFLINE', `A conexão "${conn?.name ?? '?'}" não está conectada ao WhatsApp`);
    }
    const now = new Date();
    await prisma.campaign.update({
      where: { id },
      data: { status: 'RUNNING', nextSendAt: c.startAt && c.startAt > now ? c.startAt : now },
    });
    return withCounts(id);
  });

  app.post('/campaigns/:id/pause', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const c = await own(req, id);
    if (c.status !== 'RUNNING') throw badRequest('INVALID_STATUS', 'A campanha não está em andamento');
    await prisma.campaign.update({ where: { id }, data: { status: 'PAUSED' } });
    return withCounts(id);
  });

  app.post('/campaigns/:id/cancel', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const c = await own(req, id);
    if (['DONE', 'CANCELED'].includes(c.status)) throw badRequest('INVALID_STATUS', 'A campanha já terminou');
    await prisma.campaign.update({ where: { id }, data: { status: 'CANCELED', nextSendAt: null } });
    await prisma.campaignContact.updateMany({ where: { campaignId: id, status: 'PENDING' }, data: { status: 'CANCELED' } });
    return withCounts(id);
  });

  app.delete('/campaigns/:id', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const c = await own(req, id);
    if (c.status === 'RUNNING') throw badRequest('INVALID_STATUS', 'Pause ou cancele a campanha antes de excluir');
    await prisma.campaign.delete({ where: { id } });
    return reply.code(204).send();
  });
}
