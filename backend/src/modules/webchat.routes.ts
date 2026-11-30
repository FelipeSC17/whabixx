import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { notFound } from '../errors.js';
import { handleProviderEvents, webchatDefaults } from '../services/channels.js';

const keyParam = z.object({ key: z.string().min(4).max(80) });
const visitorId = z.string().regex(/^[a-f0-9]{32}$/, 'Sessão inválida');

/** Chat do site: script de instalação e rotas públicas usadas pela janelinha do visitante. */
export async function webchatRoutes(app: FastifyInstance) {
  const { prisma, config } = app;
  const limit = (max: number) => ({ rateLimit: { max: config.NODE_ENV === 'test' ? 10_000 : max, timeWindow: '1 minute' } });
  const appUrl = config.FRONTEND_URL.split(',')[0].trim().replace(/\/+$/, '');

  const getConn = async (key: string) => {
    const c = await prisma.connection.findUnique({ where: { instanceKey: key }, include: { tenant: { select: { name: true, status: true } } } });
    if (!c || c.provider !== 'WEBCHAT' || c.tenant.status !== 'ACTIVE') throw notFound('Chat');
    return c;
  };
  const settingsOf = (c: { settings: unknown }) => ({ ...webchatDefaults, ...((c.settings ?? {}) as object) }) as typeof webchatDefaults;

  /** Script para colar no site: <script src=".../webchat.js?key=CHAVE" async></script> */
  app.get('/webchat.js', { config: limit(300) }, async (req, reply) => {
    const { key } = z.object({ key: z.string().min(4).max(80) }).parse(req.query);
    const c = await getConn(key).catch(() => null);
    reply.header('content-type', 'application/javascript; charset=utf-8');
    reply.header('cross-origin-resource-policy', 'cross-origin');
    reply.header('cache-control', 'public, max-age=300');
    if (!c) return '/* Whabixx: chat não encontrado ou desativado */';
    const s = settingsOf(c);
    const cfg = JSON.stringify({ url: `${appUrl}/#/webchat/${encodeURIComponent(key)}`, color: s.color, side: s.position === 'left' ? 'left' : 'right', title: s.title });
    return `(function(){if(window.__whabixxChat)return;window.__whabixxChat=1;var c=${cfg};
var b=document.createElement('button');b.type='button';b.setAttribute('aria-label',c.title);b.title=c.title;
b.style.cssText='position:fixed;bottom:20px;'+c.side+':20px;width:60px;height:60px;border-radius:50%;border:0;cursor:pointer;z-index:2147483646;box-shadow:0 6px 20px rgba(0,0,0,.25);background:'+c.color;
b.innerHTML='<svg width="28" height="28" viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8l-4 4V6a2 2 0 0 1 2-2z"/></svg>';
var f=document.createElement('iframe');f.src=c.url;f.title=c.title;f.allow='clipboard-write';
f.style.cssText='position:fixed;bottom:92px;'+c.side+':20px;width:370px;max-width:calc(100vw - 40px);height:560px;max-height:calc(100vh - 120px);border:0;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.25);z-index:2147483647;display:none;background:#fff';
b.onclick=function(){f.style.display=f.style.display==='none'?'block':'none';};
document.body.appendChild(f);document.body.appendChild(b);})();`;
  });

  app.get('/public/webchat/:key/config', { config: limit(120) }, async (req) => {
    const c = await getConn(keyParam.parse(req.params).key);
    return { ...settingsOf(c), company: c.tenant.name };
  });

  /** Início da conversa: cria o visitante (contato do canal "web:"). */
  app.post('/public/webchat/:key/session', { config: limit(10) }, async (req) => {
    const c = await getConn(keyParam.parse(req.params).key);
    const b = z
      .object({ name: z.string().trim().max(80).optional(), phone: z.string().trim().max(25).optional(), email: z.string().trim().email().max(120).optional().or(z.literal('')) })
      .parse(req.body);
    const id = randomBytes(16).toString('hex');
    const name = b.name || `Visitante ${id.slice(0, 4).toUpperCase()}`;
    const phone = b.phone?.replace(/\D/g, '');
    await prisma.contact.create({
      data: { tenantId: c.tenantId, number: `web:${id}`, name, email: b.email || null, notes: phone ? `WhatsApp informado no chat do site: ${phone}` : null },
    });
    return { visitorId: id, name };
  });

  app.post('/public/webchat/:key/messages', { config: limit(30) }, async (req, reply) => {
    const c = await getConn(keyParam.parse(req.params).key);
    const b = z.object({ visitorId, text: z.string().trim().min(1).max(2000) }).parse(req.body);
    const contact = await prisma.contact.findUnique({ where: { tenantId_number: { tenantId: c.tenantId, number: `web:${b.visitorId}` } } });
    if (!contact) throw notFound('Sessão');
    await handleProviderEvents(app, c, [
      { type: 'message', id: `wv_${randomBytes(8).toString('hex')}`, chat: `web:${b.visitorId}`, fromMe: false, text: b.text, senderName: contact.name, timestamp: Date.now() },
    ]);
    return reply.code(201).send({ ok: true });
  });

  /** A janelinha pergunta de tempos em tempos se chegou resposta. */
  app.get('/public/webchat/:key/messages', { config: limit(120) }, async (req) => {
    const c = await getConn(keyParam.parse(req.params).key);
    const q = z.object({ visitorId, afterId: z.coerce.number().int().min(0).default(0) }).parse(req.query);
    const contact = await prisma.contact.findUnique({ where: { tenantId_number: { tenantId: c.tenantId, number: `web:${q.visitorId}` } } });
    if (!contact) throw notFound('Sessão');
    const msgs = await prisma.message.findMany({
      where: { ticket: { contactId: contact.id }, id: { gt: q.afterId } },
      orderBy: { id: 'asc' },
      take: 100,
      select: { id: true, fromMe: true, body: true, senderName: true, createdAt: true },
    });
    // Só o primeiro nome do atendente aparece para o visitante.
    return msgs.map((m) => ({ ...m, senderName: m.fromMe ? (m.senderName ?? '').split(' ')[0] || null : null }));
  });
}
