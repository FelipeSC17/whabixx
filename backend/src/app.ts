import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import type { PrismaClient } from '@prisma/client';
import { ZodError } from 'zod';
import type { Config } from './config.js';
import { AppError } from './errors.js';
import { authRoutes } from './modules/auth.routes.js';
import { userRoutes } from './modules/users.routes.js';
import { saasRoutes } from './modules/saas.routes.js';
import { systemRoutes } from './modules/system.routes.js';
import { connectionRoutes } from './modules/connections.routes.js';
import { ticketRoutes } from './modules/tickets.routes.js';
import { contactRoutes } from './modules/contacts.routes.js';
import { queueRoutes } from './modules/queues.routes.js';
import { managementRoutes } from './modules/management.routes.js';
import { flowRoutes } from './modules/flows.routes.js';
import { ruleRoutes } from './modules/rules.routes.js';
import { knowledgeRoutes } from './modules/knowledge.routes.js';
import { campaignRoutes } from './modules/campaigns.routes.js';
import { crmRoutes } from './modules/crm.routes.js';
import { reportRoutes } from './modules/reports.routes.js';
import { billingRoutes } from './modules/billing.routes.js';
import { platformRoutes } from './modules/platform.routes.js';
import { workspaceRoutes } from './modules/workspace.routes.js';
import { webchatRoutes } from './modules/webchat.routes.js';
import { growthRoutes } from './modules/growth.routes.js';
import { saasAdminRoutes } from './modules/saasadmin.routes.js';
import { metaRoutes } from './modules/meta.routes.js';
import { mailSmsRoutes } from './modules/mailsms.routes.js';
import { registerAudit } from './services/audit.js';
import { agendaRoutes, publicBookingRoutes } from './modules/agenda.routes.js';
import { makeAiClient, type AiClient } from './services/ai.js';
import { noopRealtime, type Realtime } from './realtime.js';
import { makeCipher, type Cipher } from './crypto.js';
import { makeProviderRegistry, type ProviderRegistry } from './providers/registry.js';
import { ProviderError } from './providers/types.js';

declare module 'fastify' {
  interface FastifyInstance {
    prisma: PrismaClient;
    config: Config;
    cipher: Cipher;
    providers: ProviderRegistry;
    realtime: Realtime;
    /** Cria o cliente de IA (substituído nos testes). */
    aiFactory: () => Promise<AiClient>;
  }
}

export async function buildApp(opts: { config: Config; prisma: PrismaClient; logger?: boolean }) {
  const app = Fastify({ logger: opts.logger ?? true, trustProxy: true });
  app.decorate('prisma', opts.prisma);
  app.decorate('config', opts.config);
  const cipher = makeCipher(opts.config.APP_ENCRYPTION_KEY);
  app.decorate('cipher', cipher);
  app.decorate('providers', makeProviderRegistry(opts.prisma, cipher, { telegramApiUrl: opts.config.TELEGRAM_API_URL, metaGraphUrl: opts.config.META_GRAPH_URL }));
  app.decorate('realtime', noopRealtime());
  app.decorate('aiFactory', () => makeAiClient(opts.prisma, cipher));

  // Aceita JSON com corpo vazio (ex.: POST de ação sem dados) como {}.
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    // Guarda o corpo original: a Meta assina o texto exato do aviso.
    (req as { rawBody?: string }).rawBody = String(body ?? '');
    if (!body || !String(body).trim()) return done(null, {});
    try {
      done(null, JSON.parse(String(body)));
    } catch {
      done(Object.assign(new Error('JSON inválido'), { statusCode: 400 }), undefined);
    }
  });

  await app.register(helmet);
  await app.register(cors, { origin: opts.config.FRONTEND_URL.split(','), credentials: true });
  await app.register(rateLimit, {
    global: false,
    // Nos testes cada chamada vem do mesmo IP; o limite fica alto para não interferir.
    ...(opts.config.NODE_ENV === 'test' ? { max: 10_000 } : {}),
  });
  await app.register(jwt, { secret: opts.config.JWT_SECRET });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({
        code: 'VALIDATION',
        message: 'Dados inválidos',
        issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    if (err instanceof ProviderError) {
      req.log.warn({ err }, 'erro do motor de WhatsApp');
      return reply.code(502).send({ code: 'PROVIDER_ERROR', message: `Falha no motor de WhatsApp: ${err.message}` });
    }
    if (err instanceof AppError) {
      return reply.code(err.statusCode).send({ code: err.code, message: err.message });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) {
      return reply.code(status).send({ code: 'REQUEST', message: (err as Error).message });
    }
    req.log.error(err);
    return reply.code(500).send({ code: 'INTERNAL', message: 'Erro interno' });
  });

  registerAudit(app);
  app.get('/health', async () => ({ status: 'ok' }));
  await app.register(authRoutes);
  await app.register(userRoutes);
  await app.register(saasRoutes);
  await app.register(systemRoutes);
  await app.register(connectionRoutes);
  await app.register(ticketRoutes);
  await app.register(contactRoutes);
  await app.register(queueRoutes);
  await app.register(managementRoutes);
  await app.register(flowRoutes);
  await app.register(ruleRoutes);
  await app.register(knowledgeRoutes);
  await app.register(campaignRoutes);
  await app.register(crmRoutes);
  await app.register(agendaRoutes);
  await app.register(publicBookingRoutes);
  await app.register(reportRoutes);
  await app.register(billingRoutes);
  await app.register(platformRoutes);
  await app.register(workspaceRoutes);
  await app.register(webchatRoutes);
  await app.register(growthRoutes);
  await app.register(saasAdminRoutes);
  await app.register(metaRoutes);
  await app.register(mailSmsRoutes);
  return app;
}
