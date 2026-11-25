import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { Connection, ConnectionStatus } from '@prisma/client';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { atLeast, authenticate } from '../auth/guards.js';
import { badRequest, notFound } from '../errors.js';
import { PROVIDERS } from '../providers/registry.js';
import type { InstanceRef, LinkStatus, ProviderName } from '../providers/types.js';
import { ingestMessage } from '../services/tickets.js';
import { sendAndStore } from '../services/outbound.js';
import { onCustomerMessage } from '../services/automation.js';

const createBody = z.object({
  name: z.string().trim().min(1).max(60),
  provider: z.enum(PROVIDERS as [string, ...string[]]),
});
const updateBody = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  isDefault: z.boolean().optional(),
  /** Chatbot que atende as conversas novas desta conexão (null = nenhum). */
  chatFlowId: z.number().int().positive().nullable().optional(),
});
const idParam = z.object({ id: z.coerce.number().int().positive() });
const sendBody = z.object({
  to: z.string().regex(/^\d{10,15}$/, 'Número só com dígitos, com DDI e DDD (ex.: 5511999990000)'),
  text: z.string().min(1).max(4096),
});
const hookParams = z.object({
  provider: z.string(),
  id: z.coerce.number().int().positive(),
  secret: z.string().min(1).max(200),
});

/** O que a API devolve: nunca expõe credenciais da instância nem o segredo do webhook. */
export function publicConnection(c: Connection) {
  const { instanceToken: _t, webhookSecret: _s, instanceKey: _k, ...rest } = c;
  return rest;
}

const fromLink = (s: LinkStatus, hasQr: boolean): ConnectionStatus =>
  s === 'CONNECTED' ? 'CONNECTED' : hasQr ? 'QRCODE' : s === 'CONNECTING' ? 'CONNECTING' : 'DISCONNECTED';

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export async function connectionRoutes(app: FastifyInstance) {
  const { prisma, cipher, providers, config } = app;

  const ref = (c: Connection): InstanceRef => ({
    key: c.instanceKey,
    secret: c.instanceToken ? cipher.decrypt(c.instanceToken) : null,
  });

  async function findOwn(req: FastifyRequest, id: number) {
    const where = req.user.role === 'SUPER' ? { id } : { id, tenantId: req.user.tenantId };
    const c = await prisma.connection.findFirst({ where });
    if (!c) throw notFound('Conexão');
    return c;
  }

  // ---------- Webhook público dos motores (autenticado pelo segredo na URL) ----------
  app.post('/webhooks/:provider/:id/:secret', async (req, reply) => {
    const p = hookParams.safeParse(req.params);
    if (!p.success) return reply.code(404).send();
    const c = await prisma.connection.findUnique({ where: { id: p.data.id } });
    if (!c || c.provider !== p.data.provider || !safeEqual(c.webhookSecret, p.data.secret)) {
      return reply.code(404).send();
    }
    const provider = await providers.get(c.provider as ProviderName).catch(() => null);
    if (!provider) return reply.code(202).send();
    for (const ev of provider.parseWebhook(req.body)) {
      if (ev.type === 'qr') {
        await prisma.connection.update({ where: { id: c.id }, data: { status: 'QRCODE', qrCode: ev.qr } });
      } else if (ev.type === 'status') {
        await prisma.connection.update({
          where: { id: c.id },
          data: {
            status: fromLink(ev.status, false),
            ...(ev.status !== 'CONNECTING' ? { qrCode: null } : {}),
            ...(ev.phone ? { phone: ev.phone } : {}),
          },
        });
      }
      else if (ev.type === 'message') {
        await ingestMessage(
          {
            prisma,
            realtime: app.realtime,
            send: (conn, opts) => sendAndStore(app, conn, opts),
            afterCustomerMessage: (ticketId, text, isNew) => onCustomerMessage(app, c, ticketId, text, isNew),
          },
          c,
          ev,
        );
      }
    }
    return reply.code(200).send({ ok: true });
  });

  // ---------- Rotas autenticadas ----------
  await app.register(async (r) => {
    r.addHook('preHandler', authenticate);

    r.get('/connections', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
      const list = await prisma.connection.findMany({ where: { tenantId: req.user.tenantId }, orderBy: { id: 'asc' } });
      return list.map(publicConnection);
    });

    r.post('/connections', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
      const body = createBody.parse(req.body);
      const providerName = body.provider as ProviderName;
      const tenant = await prisma.tenant.findUniqueOrThrow({
        where: { id: req.user.tenantId },
        include: { plan: true, _count: { select: { connections: true } } },
      });
      if (tenant._count.connections >= tenant.plan.maxConnections) {
        throw badRequest('PLAN_CONNECTION_LIMIT', `O plano permite no máximo ${tenant.plan.maxConnections} conexões`);
      }
      const provider = await providers.get(providerName);
      const conn = await prisma.connection.create({
        data: {
          tenantId: tenant.id,
          name: body.name,
          provider: providerName,
          instanceKey: `wb-${tenant.id}-${randomBytes(6).toString('hex')}`,
          webhookSecret: randomBytes(24).toString('hex'),
          isDefault: tenant._count.connections === 0,
        },
      });
      try {
        const webhook = `${config.PUBLIC_API_URL.replace(/\/+$/, '')}/webhooks/${providerName}/${conn.id}/${conn.webhookSecret}`;
        const { secret } = await provider.createInstance(conn.instanceKey, webhook);
        const saved = await prisma.connection.update({
          where: { id: conn.id },
          data: { instanceToken: secret ? cipher.encrypt(secret) : null },
        });
        return reply.code(201).send(publicConnection(saved));
      } catch (e) {
        await prisma.connection.delete({ where: { id: conn.id } });
        throw e;
      }
    });

    r.put('/connections/:id', { preHandler: atLeast('ADMIN') }, async (req) => {
      const { id } = idParam.parse(req.params);
      const body = updateBody.parse(req.body);
      const c = await findOwn(req, id);
      if (body.chatFlowId && !(await prisma.chatFlow.findFirst({ where: { id: body.chatFlowId, tenantId: c.tenantId } }))) {
        throw notFound('Chatbot');
      }
      if (body.isDefault) {
        await prisma.connection.updateMany({ where: { tenantId: c.tenantId }, data: { isDefault: false } });
      }
      return publicConnection(await prisma.connection.update({ where: { id }, data: body }));
    });

    r.delete('/connections/:id', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
      const { id } = idParam.parse(req.params);
      const c = await findOwn(req, id);
      try {
        await (await providers.get(c.provider as ProviderName)).remove(ref(c));
      } catch (e) {
        // A conexão sai do Whabixx mesmo se o motor estiver fora; fica registrado para limpeza manual.
        req.log.warn({ err: e, connectionId: id }, 'falha ao remover instância no motor');
      }
      await prisma.connection.delete({ where: { id } });
      return reply.code(204).send();
    });

    r.post('/connections/:id/connect', { preHandler: atLeast('ADMIN') }, async (req) => {
      const { id } = idParam.parse(req.params);
      const c = await findOwn(req, id);
      const res = await (await providers.get(c.provider as ProviderName)).connect(ref(c));
      const updated = await prisma.connection.update({
        where: { id },
        data: { status: fromLink(res.status, !!res.qr), qrCode: res.qr ?? (res.status === 'CONNECTED' ? null : c.qrCode) },
      });
      return publicConnection(updated);
    });

    r.post('/connections/:id/refresh', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
      const { id } = idParam.parse(req.params);
      const c = await findOwn(req, id);
      const s = await (await providers.get(c.provider as ProviderName)).status(ref(c));
      const keepQr = s.status !== 'CONNECTED' && c.status === 'QRCODE';
      const updated = await prisma.connection.update({
        where: { id },
        data: {
          status: keepQr ? 'QRCODE' : fromLink(s.status, false),
          ...(keepQr ? {} : { qrCode: null }),
          ...(s.phone ? { phone: s.phone } : {}),
        },
      });
      return publicConnection(updated);
    });

    r.post('/connections/:id/logout', { preHandler: atLeast('ADMIN') }, async (req) => {
      const { id } = idParam.parse(req.params);
      const c = await findOwn(req, id);
      await (await providers.get(c.provider as ProviderName)).logout(ref(c));
      return publicConnection(
        await prisma.connection.update({ where: { id }, data: { status: 'DISCONNECTED', qrCode: null } }),
      );
    });

    r.post('/connections/:id/send-test', { preHandler: atLeast('ADMIN') }, async (req) => {
      const { id } = idParam.parse(req.params);
      const { to, text } = sendBody.parse(req.body);
      const c = await findOwn(req, id);
      return (await providers.get(c.provider as ProviderName)).sendText(ref(c), to, text);
    });
  });
}
