import Anthropic from '@anthropic-ai/sdk';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { atLeast, authenticate } from '../auth/guards.js';
import { AppError, badRequest, forbidden, notFound } from '../errors.js';
import { hasAiKey, saveAiKey } from '../services/ai.js';
import { getTenantSettings } from '../services/settings.js';

const articleBody = z.object({
  title: z.string().trim().min(1).max(150),
  content: z.string().trim().min(1).max(20000),
  isActive: z.boolean().default(true),
});
const idParam = z.object({ id: z.coerce.number().int().positive() });

/** Base de conhecimento, chave de IA da plataforma e sugestão de resposta. */
export async function knowledgeRoutes(app: FastifyInstance) {
  const { prisma } = app;
  app.addHook('preHandler', authenticate);

  // ---------- Base de conhecimento ----------
  app.get('/knowledge', async (req) =>
    prisma.knowledgeArticle.findMany({ where: { tenantId: req.user.tenantId }, orderBy: { title: 'asc' } }),
  );
  app.post('/knowledge', { preHandler: atLeast('SUPERVISOR') }, async (req, reply) => {
    const data = articleBody.parse(req.body);
    return reply.code(201).send(await prisma.knowledgeArticle.create({ data: { ...data, tenantId: req.user.tenantId } }));
  });
  app.put('/knowledge/:id', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
    const { id } = idParam.parse(req.params);
    if (!(await prisma.knowledgeArticle.findFirst({ where: { id, tenantId: req.user.tenantId } }))) throw notFound('Artigo');
    return prisma.knowledgeArticle.update({ where: { id }, data: articleBody.partial().parse(req.body) });
  });
  app.delete('/knowledge/:id', { preHandler: atLeast('SUPERVISOR') }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!(await prisma.knowledgeArticle.findFirst({ where: { id, tenantId: req.user.tenantId } }))) throw notFound('Artigo');
    await prisma.knowledgeArticle.delete({ where: { id } });
    return reply.code(204).send();
  });

  // ---------- Chave de IA (só o super admin) ----------
  app.get('/system/ai', { preHandler: atLeast('SUPER') }, async () => ({ configured: await hasAiKey(prisma) }));
  app.put('/system/ai', { preHandler: atLeast('SUPER') }, async (req) => {
    const { apiKey } = z.object({ apiKey: z.string().trim().min(10).nullable() }).parse(req.body);
    await saveAiKey(prisma, app.cipher, apiKey);
    return { configured: !!apiKey };
  });

  // ---------- Sugestão de resposta ----------
  app.get('/ai/status', async (req) => {
    const s = await getTenantSettings(prisma, req.user.tenantId);
    return { available: s.aiSuggestEnabled && (await hasAiKey(prisma)) };
  });

  app.post('/tickets/:id/suggest-reply', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const { id } = idParam.parse(req.params);
    const settings = await getTenantSettings(prisma, req.user.tenantId);
    if (!settings.aiSuggestEnabled) throw forbidden('A sugestão por IA está desligada para esta empresa');
    const ticket = await prisma.ticket.findFirst({ where: { id, tenantId: req.user.tenantId }, include: { tenant: true } });
    if (!ticket) throw notFound('Atendimento');
    if (req.user.role === 'AGENT' && ticket.userId !== req.user.sub && ticket.status !== 'PENDING') throw forbidden();
    const [articles, recent] = await Promise.all([
      prisma.knowledgeArticle.findMany({ where: { tenantId: ticket.tenantId, isActive: true }, orderBy: { id: 'asc' }, take: 100 }),
      prisma.message.findMany({ where: { ticketId: id }, orderBy: { id: 'desc' }, take: 30 }),
    ]);
    if (!recent.length) throw badRequest('NO_MESSAGES', 'A conversa ainda não tem mensagens');
    try {
      const ai = await app.aiFactory();
      const suggestion = await ai.suggestReply({
        companyName: ticket.tenant.name,
        articles: articles.map((a) => ({ title: a.title, content: a.content })),
        history: recent.reverse().map((m) => ({ fromMe: m.fromMe, body: m.body })),
      });
      return { suggestion };
    } catch (e) {
      if (e instanceof AppError) throw e;
      if (e instanceof Anthropic.AuthenticationError) throw new AppError(502, 'AI_AUTH', 'A chave da IA é inválida. Avise o administrador da plataforma.');
      if (e instanceof Anthropic.RateLimitError) throw new AppError(429, 'AI_RATE_LIMIT', 'A IA está ocupada. Tente de novo em instantes.');
      if (e instanceof Anthropic.APIError) throw new AppError(502, 'AI_ERROR', 'A IA não respondeu agora. Tente de novo.');
      throw e;
    }
  });
}
