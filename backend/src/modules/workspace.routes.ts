import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { atLeast, authenticate } from '../auth/guards.js';
import { badRequest, notFound } from '../errors.js';

const idParam = z.object({ id: z.coerce.number().int().positive() });

const pixKeyBody = z.object({
  label: z.string().trim().min(1).max(60),
  key: z.string().trim().min(3).max(120),
  holderName: z.string().trim().min(2).max(60),
  city: z.string().trim().min(2).max(40),
});
const farewellBody = z.object({
  title: z.string().trim().min(1).max(60),
  body: z.string().trim().min(1).max(2000),
  isDefault: z.boolean().default(false),
});

/** Chaves Pix, mensagens de despedida e chat interno da equipe. */
export async function workspaceRoutes(app: FastifyInstance) {
  const { prisma } = app;
  app.addHook('preHandler', authenticate);
  const tid = (req: FastifyRequest) => req.user.tenantId;

  // ---------------- Chaves Pix ----------------
  app.get('/pix-keys', async (req) => prisma.pixKey.findMany({ where: { tenantId: tid(req) }, orderBy: { id: 'asc' } }));
  app.post('/pix-keys', { preHandler: atLeast('ADMIN') }, async (req, reply) =>
    reply.code(201).send(await prisma.pixKey.create({ data: { ...pixKeyBody.parse(req.body), tenantId: tid(req) } })),
  );
  app.put('/pix-keys/:id', { preHandler: atLeast('ADMIN') }, async (req) => {
    const { id } = idParam.parse(req.params);
    if (!(await prisma.pixKey.findFirst({ where: { id, tenantId: tid(req) } }))) throw notFound('Chave Pix');
    return prisma.pixKey.update({ where: { id }, data: pixKeyBody.parse(req.body) });
  });
  app.delete('/pix-keys/:id', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!(await prisma.pixKey.findFirst({ where: { id, tenantId: tid(req) } }))) throw notFound('Chave Pix');
    await prisma.pixKey.delete({ where: { id } });
    return reply.code(204).send();
  });

  // ---------------- Mensagens de despedida ----------------
  app.get('/farewells', async (req) => prisma.farewellMessage.findMany({ where: { tenantId: tid(req) }, orderBy: [{ isDefault: 'desc' }, { id: 'asc' }] }));
  const saveFarewell = async (req: FastifyRequest, id?: number) => {
    const data = farewellBody.parse(req.body);
    if (data.isDefault) await prisma.farewellMessage.updateMany({ where: { tenantId: tid(req) }, data: { isDefault: false } });
    return id ? prisma.farewellMessage.update({ where: { id }, data }) : prisma.farewellMessage.create({ data: { ...data, tenantId: tid(req) } });
  };
  app.post('/farewells', { preHandler: atLeast('ADMIN') }, async (req, reply) => reply.code(201).send(await saveFarewell(req)));
  app.put('/farewells/:id', { preHandler: atLeast('ADMIN') }, async (req) => {
    const { id } = idParam.parse(req.params);
    if (!(await prisma.farewellMessage.findFirst({ where: { id, tenantId: tid(req) } }))) throw notFound('Mensagem de despedida');
    return saveFarewell(req, id);
  });
  app.delete('/farewells/:id', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!(await prisma.farewellMessage.findFirst({ where: { id, tenantId: tid(req) } }))) throw notFound('Mensagem de despedida');
    await prisma.farewellMessage.delete({ where: { id } });
    return reply.code(204).send();
  });

  // ---------------- Chat interno ----------------
  const memberOf = async (req: FastifyRequest, roomId: number) => {
    const room = await prisma.chatRoom.findFirst({ where: { id: roomId, tenantId: tid(req), members: { some: { userId: req.user.sub } } }, include: { members: true } });
    if (!room) throw notFound('Conversa');
    return room;
  };
  const sameTenantUsers = async (req: FastifyRequest, ids: number[]) => {
    const n = await prisma.user.count({ where: { id: { in: ids }, tenantId: tid(req), isActive: true } });
    if (n !== new Set(ids).size) throw badRequest('BAD_USERS', 'Participante inválido');
  };

  /** Minhas conversas, com a última mensagem e quantas não li. */
  app.get('/internal-chat/rooms', async (req) => {
    const rooms = await prisma.chatRoom.findMany({
      where: { tenantId: tid(req), members: { some: { userId: req.user.sub } } },
      orderBy: { lastAt: 'desc' },
      include: { members: true, messages: { orderBy: { id: 'desc' }, take: 1 } },
      take: 100,
    });
    const users = await prisma.user.findMany({ where: { tenantId: tid(req) }, select: { id: true, name: true } });
    const nameOf = (id: number) => users.find((u) => u.id === id)?.name ?? 'Usuário removido';
    const online = new Set(app.realtime.onlineUsers(tid(req)));
    return Promise.all(
      rooms.map(async (r) => {
        const me = r.members.find((m) => m.userId === req.user.sub)!;
        const other = r.isGroup ? null : r.members.find((m) => m.userId !== req.user.sub);
        const unread = await prisma.chatMessage.count({ where: { roomId: r.id, createdAt: { gt: me.lastReadAt }, userId: { not: req.user.sub } } });
        return {
          id: r.id, isGroup: r.isGroup,
          name: r.isGroup ? r.name : nameOf(other?.userId ?? req.user.sub),
          otherUserId: other?.userId ?? null, online: other ? online.has(other.userId) : false,
          members: r.members.map((m) => ({ id: m.userId, name: nameOf(m.userId) })),
          last: r.messages[0] ? { body: r.messages[0].body, at: r.messages[0].createdAt, mine: r.messages[0].userId === req.user.sub } : null,
          unread,
        };
      }),
    );
  });

  /** Abre (ou reaproveita) a conversa direta com alguém. */
  app.post('/internal-chat/direct', async (req) => {
    const { userId } = z.object({ userId: z.number().int().positive() }).parse(req.body);
    if (userId === req.user.sub) throw badRequest('SELF', 'Escolha outra pessoa');
    await sameTenantUsers(req, [userId]);
    const existing = await prisma.chatRoom.findFirst({
      where: { tenantId: tid(req), isGroup: false, AND: [{ members: { some: { userId: req.user.sub } } }, { members: { some: { userId } } }] },
    });
    if (existing) return { id: existing.id };
    const room = await prisma.chatRoom.create({ data: { tenantId: tid(req), createdById: req.user.sub, members: { create: [{ userId: req.user.sub }, { userId }] } } });
    return { id: room.id };
  });

  app.post('/internal-chat/groups', async (req, reply) => {
    const { name, userIds } = z.object({ name: z.string().trim().min(1).max(60), userIds: z.array(z.number().int().positive()).min(1).max(100) }).parse(req.body);
    const ids = [...new Set([req.user.sub, ...userIds])];
    await sameTenantUsers(req, ids);
    const room = await prisma.chatRoom.create({ data: { tenantId: tid(req), name, isGroup: true, createdById: req.user.sub, members: { create: ids.map((userId) => ({ userId })) } } });
    app.realtime.toUsers(ids, 'internal:room', { id: room.id });
    return reply.code(201).send({ id: room.id });
  });

  app.get('/internal-chat/rooms/:id/messages', async (req) => {
    const { id } = idParam.parse(req.params);
    const { beforeId } = z.object({ beforeId: z.coerce.number().int().positive().optional() }).parse(req.query);
    await memberOf(req, id);
    const msgs = await prisma.chatMessage.findMany({ where: { roomId: id, ...(beforeId ? { id: { lt: beforeId } } : {}) }, orderBy: { id: 'desc' }, take: 60 });
    return msgs.reverse();
  });

  app.post('/internal-chat/rooms/:id/messages', async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const { body } = z.object({ body: z.string().trim().min(1).max(4000) }).parse(req.body);
    const room = await memberOf(req, id);
    const msg = await prisma.chatMessage.create({ data: { roomId: id, userId: req.user.sub, body } });
    await prisma.chatRoom.update({ where: { id }, data: { lastAt: msg.createdAt } });
    await prisma.chatMember.update({ where: { roomId_userId: { roomId: id, userId: req.user.sub } }, data: { lastReadAt: msg.createdAt } });
    app.realtime.toUsers(room.members.map((m) => m.userId), 'internal:message', { roomId: id, message: msg });
    return reply.code(201).send(msg);
  });

  app.post('/internal-chat/rooms/:id/read', async (req) => {
    const { id } = idParam.parse(req.params);
    await memberOf(req, id);
    await prisma.chatMember.update({ where: { roomId_userId: { roomId: id, userId: req.user.sub } }, data: { lastReadAt: new Date() } });
    return { ok: true };
  });

  /** Total de mensagens não lidas (para o número no menu). */
  app.get('/internal-chat/unread', async (req) => {
    const mine = await prisma.chatMember.findMany({ where: { userId: req.user.sub, room: { tenantId: tid(req) } } });
    let total = 0;
    for (const m of mine) total += await prisma.chatMessage.count({ where: { roomId: m.roomId, createdAt: { gt: m.lastReadAt }, userId: { not: req.user.sub } } });
    return { total };
  });
}
