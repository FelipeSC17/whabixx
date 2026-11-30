import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Connection, Prisma } from '@prisma/client';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { atLeast, authenticate } from '../auth/guards.js';
import { AppError, badRequest, notFound } from '../errors.js';
import { MetaProvider, metaPrefix } from '../providers/meta.js';
import type { InstanceRef, ProviderEvent } from '../providers/types.js';
import { handleProviderEvents } from '../services/channels.js';
import { getConfig, getSecret, hasSecret, setConfig, setSecret } from '../services/sysconfig.js';
import { ticketInclude } from '../services/tickets.js';

const META_KEY = 'meta.config';
const META_SECRET = 'meta.appSecret';
const idParam = z.object({ id: z.coerce.number().int().positive() });
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Texto da mensagem recebida (WhatsApp Oficial), com rótulo para mídias. */
function waText(m: any): string {
  switch (m?.type) {
    case 'text': return m.text?.body ?? '';
    case 'button': return m.button?.text ?? '';
    case 'interactive': return m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '[resposta]';
    case 'image': return m.image?.caption ? `[imagem] ${m.image.caption}` : '[imagem]';
    case 'video': return '[vídeo]';
    case 'audio': return '[áudio]';
    case 'document': return `[documento] ${m.document?.filename ?? ''}`.trim();
    case 'location': return '[localização]';
    case 'sticker': return '[figurinha]';
    default: return '[mensagem não suportada]';
  }
}

/** WhatsApp Oficial, Instagram e Messenger: webhook único da plataforma, modelos e configuração. */
export async function metaRoutes(app: FastifyInstance) {
  const { prisma, cipher, config } = app;

  const metaConfig = async () => {
    const cfg = await getConfig(prisma, META_KEY, { verifyToken: '' });
    if (!cfg.verifyToken) {
      cfg.verifyToken = randomBytes(18).toString('hex');
      await setConfig(prisma, META_KEY, cfg);
    }
    return cfg;
  };
  const refOf = (c: Connection): InstanceRef => ({ key: c.instanceKey, secret: c.instanceToken ? cipher.decrypt(c.instanceToken) : null, settings: (c.settings ?? {}) as Record<string, unknown> });
  const providerOf = async (c: Connection) => (await app.providers.get(c.provider as 'WHATSAPP_CLOUD')) as MetaProvider;
  const findByJson = (provider: 'WHATSAPP_CLOUD' | 'INSTAGRAM' | 'MESSENGER', key: string, value: string) =>
    prisma.connection.findFirst({ where: { provider, settings: { path: [key], equals: value } } });

  // ================= Webhook (público) =================
  /** Verificação do webhook (feita pela Meta ao cadastrar o endereço). */
  app.get('/webhooks/meta', async (req, reply) => {
    const q = req.query as Record<string, string>;
    const cfg = await metaConfig();
    if (q['hub.mode'] === 'subscribe' && q['hub.verify_token'] && q['hub.verify_token'] === cfg.verifyToken) {
      return reply.type('text/plain').send(q['hub.challenge'] ?? '');
    }
    return reply.code(403).send('Token de verificação inválido');
  });

  app.post('/webhooks/meta', async (req, reply) => {
    // Só aceita avisos assinados pelo aplicativo da Meta da plataforma.
    const secret = await getSecret(prisma, cipher, META_SECRET);
    if (!secret) return reply.code(503).send({ code: 'META_NOT_CONFIGURED', message: 'Configure a chave secreta do aplicativo da Meta no Painel SaaS' });
    const sig = String(req.headers['x-hub-signature-256'] ?? '');
    const expected = `sha256=${createHmac('sha256', secret).update((req as FastifyRequest & { rawBody?: string }).rawBody ?? '').digest('hex')}`;
    const ok = sig.length === expected.length && timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
    if (!ok) return reply.code(401).send({ code: 'BAD_SIGNATURE' });

    const body = req.body as any;
    try {
      if (body?.object === 'whatsapp_business_account') {
        for (const entry of body.entry ?? []) {
          for (const ch of entry.changes ?? []) {
            const v = ch.value ?? {};
            const phoneId = str(v.metadata?.phone_number_id);
            if (!phoneId || !v.messages?.length) continue;
            const conn = await findByJson('WHATSAPP_CLOUD', 'phoneNumberId', phoneId);
            if (!conn) continue;
            const names = new Map<string, string>((v.contacts ?? []).map((c: any) => [str(c.wa_id), str(c.profile?.name)]));
            const events: ProviderEvent[] = v.messages.map((m: any) => ({
              type: 'message', id: str(m.id), chat: str(m.from), fromMe: false, text: waText(m), senderName: names.get(str(m.from)) || undefined, timestamp: (Number(m.timestamp) || 0) * 1000,
            }));
            await handleProviderEvents(app, conn, events);
          }
        }
      } else if (body?.object === 'page' || body?.object === 'instagram') {
        const kind = body.object === 'page' ? 'MESSENGER' : 'INSTAGRAM';
        for (const entry of body.entry ?? []) {
          const conn = await findByJson(kind, kind === 'MESSENGER' ? 'pageId' : 'igAccountId', str(entry.id));
          if (!conn) continue;
          const provider = await providerOf(conn);
          const events: ProviderEvent[] = [];
          for (const m of entry.messaging ?? []) {
            if (!m.message || m.message.is_echo) continue;
            const from = str(m.sender?.id);
            const chat = `${metaPrefix[kind]}${from}`;
            const known = await prisma.contact.findUnique({ where: { tenantId_number: { tenantId: conn.tenantId, number: chat } } });
            const senderName = known ? undefined : await provider.profileName(refOf(conn), from);
            const text = m.message.text ?? (m.message.attachments?.length ? `[${m.message.attachments[0].type === 'image' ? 'imagem' : 'anexo'}]` : '[mensagem]');
            events.push({ type: 'message', id: str(m.message.mid), chat, fromMe: false, text, senderName: senderName ?? (kind === 'INSTAGRAM' ? 'Instagram' : 'Messenger'), timestamp: Number(m.timestamp) || Date.now() });
          }
          if (events.length) await handleProviderEvents(app, conn, events);
        }
      }
    } catch (e) {
      req.log.error({ err: e }, 'falha ao processar aviso da Meta');
    }
    // A Meta reenvia se não receber 200 rápido.
    return reply.send({ ok: true });
  });

  // ================= Plataforma (SUPER) =================
  app.register(async (s) => {
    s.addHook('preHandler', authenticate);
    s.addHook('preHandler', atLeast('SUPER'));
    s.get('/saas/meta', async () => {
      const cfg = await metaConfig();
      return { webhookUrl: `${config.PUBLIC_API_URL.replace(/\/+$/, '')}/webhooks/meta`, verifyToken: cfg.verifyToken, appSecretSet: await hasSecret(prisma, META_SECRET) };
    });
    s.put('/saas/meta', async (req) => {
      const b = z.object({ appSecret: z.string().trim().min(16).max(200).optional(), regenerateVerifyToken: z.boolean().optional() }).parse(req.body);
      if (b.appSecret) await setSecret(prisma, cipher, META_SECRET, b.appSecret);
      if (b.regenerateVerifyToken) await setConfig(prisma, META_KEY, { verifyToken: randomBytes(18).toString('hex') });
      return { ok: true };
    });
  });

  // ================= Modelos do WhatsApp Oficial (empresa) =================
  app.register(async (a) => {
    a.addHook('preHandler', authenticate);
    const tid = (req: FastifyRequest) => req.user.tenantId;
    const cloudConn = async (req: FastifyRequest, id: number) => {
      const c = await prisma.connection.findFirst({ where: { id, tenantId: tid(req), provider: 'WHATSAPP_CLOUD' } });
      if (!c) throw notFound('Conexão do WhatsApp Oficial');
      return c;
    };
    const save = async (c: Connection, t: { id?: string; name: string; language: string; status: string; category: string; components: unknown }) =>
      prisma.whatsAppTemplate.upsert({
        where: { connectionId_name_language: { connectionId: c.id, name: t.name, language: t.language } },
        update: { status: t.status, category: t.category, components: t.components as Prisma.InputJsonValue, externalId: t.id ?? null },
        create: { tenantId: c.tenantId, connectionId: c.id, name: t.name, language: t.language, status: t.status, category: t.category, components: t.components as Prisma.InputJsonValue, externalId: t.id ?? null },
      });

    a.get('/templates', async (req) => {
      const q = z.object({ connectionId: z.coerce.number().int().positive().optional(), approved: z.coerce.boolean().optional() }).parse(req.query);
      return prisma.whatsAppTemplate.findMany({
        where: { tenantId: tid(req), ...(q.connectionId ? { connectionId: q.connectionId } : {}), ...(q.approved ? { status: 'APPROVED' } : {}) },
        orderBy: [{ name: 'asc' }],
      });
    });

    a.post('/templates/sync', { preHandler: atLeast('ADMIN') }, async (req) => {
      const { connectionId } = z.object({ connectionId: z.number().int().positive() }).parse(req.body);
      const c = await cloudConn(req, connectionId);
      const list = await (await providerOf(c)).listTemplates(refOf(c));
      for (const t of list) await save(c, t);
      // Some da lista o que foi apagado na Meta.
      const keep = new Set(list.map((t) => `${t.name}|${t.language}`));
      const local = await prisma.whatsAppTemplate.findMany({ where: { connectionId: c.id } });
      const gone = local.filter((t) => !keep.has(`${t.name}|${t.language}`)).map((t) => t.id);
      if (gone.length) await prisma.whatsAppTemplate.deleteMany({ where: { id: { in: gone } } });
      return { synced: list.length };
    });

    a.post('/templates', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
      const b = z
        .object({
          connectionId: z.number().int().positive(),
          name: z.string().trim().regex(/^[a-z0-9_]{1,512}$/, 'Nome: só letras minúsculas, números e _ (ex.: confirmacao_pedido)'),
          language: z.string().trim().default('pt_BR'),
          category: z.enum(['MARKETING', 'UTILITY', 'AUTHENTICATION']),
          body: z.string().trim().min(1).max(1024),
          examples: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
          footer: z.string().trim().max(60).optional(),
        })
        .parse(req.body);
      const vars = [...b.body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
      const count = vars.length ? Math.max(...vars) : 0;
      if (count && b.examples.length !== count) throw badRequest('TEMPLATE_EXAMPLES', `Dê um exemplo para cada variável ({{1}} até {{${count}}})`);
      const c = await cloudConn(req, b.connectionId);
      const r = await (await providerOf(c)).createTemplate(refOf(c), b);
      const components = [{ type: 'BODY', text: b.body }, ...(b.footer ? [{ type: 'FOOTER', text: b.footer }] : [])];
      return reply.code(201).send(await save(c, { id: r.id, name: b.name, language: b.language, status: r.status ?? 'PENDING', category: r.category ?? b.category, components }));
    });

    a.delete('/templates/:id', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
      const { id } = idParam.parse(req.params);
      const t = await prisma.whatsAppTemplate.findFirst({ where: { id, tenantId: tid(req) } });
      if (!t) throw notFound('Modelo');
      const c = await cloudConn(req, t.connectionId);
      await (await providerOf(c)).deleteTemplate(refOf(c), t.name);
      await prisma.whatsAppTemplate.delete({ where: { id } });
      return reply.code(204).send();
    });

    /** Envia um modelo aprovado no atendimento (necessário após 24h sem mensagem do cliente). */
    a.post('/tickets/:id/template', async (req, reply) => {
      const { id } = idParam.parse(req.params);
      const b = z.object({ templateId: z.number().int().positive(), params: z.array(z.string().trim().min(1).max(500)).max(20).default([]) }).parse(req.body);
      const ticket = await prisma.ticket.findFirst({ where: { id, tenantId: tid(req) }, include: { contact: true, connection: true } });
      if (!ticket) throw notFound('Atendimento');
      if (req.user.role === 'AGENT' && ticket.userId && ticket.userId !== req.user.sub) throw new AppError(403, 'FORBIDDEN', 'Este atendimento é de outra pessoa');
      if (!ticket.connection || ticket.connection.provider !== 'WHATSAPP_CLOUD') throw badRequest('NOT_CLOUD', 'Modelos só existem no WhatsApp Oficial');
      const t = await prisma.whatsAppTemplate.findFirst({ where: { id: b.templateId, connectionId: ticket.connection.id } });
      if (!t) throw notFound('Modelo');
      if (t.status !== 'APPROVED') throw badRequest('TEMPLATE_NOT_APPROVED', 'Este modelo ainda não foi aprovado pela Meta');
      const bodyText = str((t.components as any[]).find((c) => c.type === 'BODY')?.text);
      const needed = [...bodyText.matchAll(/\{\{(\d+)\}\}/g)].length;
      if (b.params.length < needed) throw badRequest('TEMPLATE_PARAMS', `Preencha as ${needed} variáveis do modelo`);
      const sent = await (await providerOf(ticket.connection)).sendTemplate(refOf(ticket.connection), ticket.contact.number, t.name, t.language, b.params);
      const rendered = bodyText.replace(/\{\{(\d+)\}\}/g, (_m, n) => b.params[Number(n) - 1] ?? '');
      const me = await prisma.user.findUnique({ where: { id: req.user.sub }, select: { name: true } });
      const message = await prisma.message.create({ data: { tenantId: ticket.tenantId, ticketId: ticket.id, fromMe: true, body: rendered, userId: req.user.sub, senderName: me?.name ?? null, externalId: sent.id ?? null } });
      const updated = await prisma.ticket.update({
        where: { id: ticket.id },
        data: {
          lastMessage: rendered.slice(0, 120), lastMessageAt: message.createdAt, firstResponseAt: ticket.firstResponseAt ?? message.createdAt,
          ...(ticket.status !== 'OPEN' ? { status: 'OPEN', userId: req.user.sub, closedAt: null } : {}),
        },
        include: ticketInclude,
      });
      app.realtime.toTenant(ticket.tenantId, 'message:new', { ticketId: ticket.id, message });
      app.realtime.toTenant(ticket.tenantId, 'ticket:update', updated);
      return reply.code(201).send(message);
    });
  });
}
