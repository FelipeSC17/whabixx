import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { Connection, Prisma } from '@prisma/client';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { atLeast, authenticate } from '../auth/guards.js';
import { badRequest, notFound } from '../errors.js';
import { CHANNELS } from '../providers/registry.js';
import type { InstanceRef, ProviderName } from '../providers/types.js';
import { fromLink, handleProviderEvents, webchatDefaults } from '../services/channels.js';

const createBody = z.object({
  name: z.string().trim().min(1).max(60),
  provider: z.enum(CHANNELS as [string, ...string[]]),
  /** Telegram: token do bot (do @BotFather). */
  botToken: z.string().trim().regex(/^\d{5,}:[\w-]{20,}$/, 'Token do bot inválido (copie do @BotFather)').optional(),
  /** Meta: token de acesso e IDs. */
  accessToken: z.string().trim().min(20).max(1000).optional(),
  phoneNumberId: z.string().trim().regex(/^\d{5,30}$/, 'ID do número: só dígitos').optional(),
  wabaId: z.string().trim().regex(/^\d{5,30}$/, 'ID da conta do WhatsApp Business: só dígitos').optional(),
  pageId: z.string().trim().regex(/^\d{5,30}$/, 'ID da página: só dígitos').optional(),
  /** E-mail: caixa e servidores. */
  email: z
    .object({
      user: z.string().trim().email(),
      password: z.string().min(1).max(300),
      fromName: z.string().trim().max(80).optional(),
      imapHost: z.string().trim().min(3).max(200),
      imapPort: z.number().int().min(1).max(65535).default(993),
      imapSecure: z.boolean().default(true),
      smtpHost: z.string().trim().min(3).max(200),
      smtpPort: z.number().int().min(1).max(65535).default(587),
      smtpSecure: z.boolean().default(false),
    })
    .optional(),
});
const webchatSettings = z.object({
  title: z.string().trim().min(1).max(60),
  subtitle: z.string().trim().max(80),
  welcome: z.string().trim().max(500),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  position: z.enum(['left', 'right']),
  askName: z.boolean(),
  askPhone: z.boolean(),
}).partial();
const updateBody = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  isDefault: z.boolean().optional(),
  /** Chatbot que atende as conversas novas desta conexão (null = nenhum). */
  chatFlowId: z.number().int().positive().nullable().optional(),
  /** Chat do site: aparência e textos. */
  settings: webchatSettings.optional(),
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
  // O chat do site precisa da chave pública para o código de instalação; o cursor interno do Telegram não sai.
  const settings = c.provider === 'TELEGRAM' ? { mode: (c.settings as { mode?: string })?.mode } : c.settings;
  // IDs da Meta não são segredo (o token fica cifrado em instanceToken).
  return { ...rest, settings, ...(c.provider === 'WEBCHAT' ? { widgetKey: c.instanceKey } : {}) };
}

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
    settings: (c.settings ?? {}) as Record<string, unknown>,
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
    await handleProviderEvents(app, c, provider.parseWebhook(req.body));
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
      if (providerName === 'TELEGRAM' && !body.botToken) throw badRequest('BOT_TOKEN_REQUIRED', 'Informe o token do bot do Telegram');
      const isMeta = ['WHATSAPP_CLOUD', 'INSTAGRAM', 'MESSENGER'].includes(providerName);
      if (isMeta && !body.accessToken) throw badRequest('META_TOKEN_REQUIRED', 'Informe o token de acesso da Meta');
      if (providerName === 'WHATSAPP_CLOUD' && (!body.phoneNumberId || !body.wabaId)) throw badRequest('META_IDS_REQUIRED', 'Informe o ID do número e o ID da conta do WhatsApp Business');
      if ((providerName === 'INSTAGRAM' || providerName === 'MESSENGER') && !body.pageId) throw badRequest('META_IDS_REQUIRED', 'Informe o ID da página do Facebook');
      if (providerName === 'EMAIL' && !body.email) throw badRequest('EMAIL_REQUIRED', 'Informe o e-mail, a senha e os servidores');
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
        const res = await provider.createInstance(conn.instanceKey, webhook, {
          token: isMeta ? body.accessToken : providerName === 'EMAIL' ? body.email?.password : body.botToken,
          ...(providerName === 'EMAIL' ? body.email : {}),
          phoneNumberId: body.phoneNumberId,
          wabaId: body.wabaId,
          pageId: body.pageId,
        });
        const settings = providerName === 'WEBCHAT' ? webchatDefaults : res.settings ?? {};
        const saved = await prisma.connection.update({
          where: { id: conn.id },
          data: {
            instanceToken: res.secret ? cipher.encrypt(res.secret) : null,
            settings: settings as Prisma.InputJsonValue,
            ...(res.status ? { status: fromLink(res.status, false) } : {}),
            ...(res.phone ? { phone: res.phone } : {}),
          },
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
      const { settings, ...rest } = body;
      const data: Prisma.ConnectionUpdateInput = { ...rest };
      if (settings && c.provider === 'WEBCHAT') data.settings = { ...webchatDefaults, ...((c.settings ?? {}) as object), ...settings };
      return publicConnection(await prisma.connection.update({ where: { id }, data }));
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
