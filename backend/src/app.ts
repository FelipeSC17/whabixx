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

declare module 'fastify' {
  interface FastifyInstance {
    prisma: PrismaClient;
    config: Config;
  }
}

export async function buildApp(opts: { config: Config; prisma: PrismaClient; logger?: boolean }) {
  const app = Fastify({ logger: opts.logger ?? true, trustProxy: true });
  app.decorate('prisma', opts.prisma);
  app.decorate('config', opts.config);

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

  app.get('/health', async () => ({ status: 'ok' }));
  await app.register(authRoutes);
  await app.register(userRoutes);
  await app.register(saasRoutes);
  return app;
}
