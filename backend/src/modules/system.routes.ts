import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { atLeast, authenticate } from '../auth/guards.js';
import { PROVIDERS } from '../providers/registry.js';

const providerParam = z.object({ name: z.enum(PROVIDERS as [string, ...string[]]) });
const providerBody = z.object({
  url: z.string().url('Informe uma URL válida, ex.: http://wuzapi:8080'),
  token: z.string().min(1).optional(),
  enabled: z.boolean(),
});

export async function systemRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  // Qualquer usuário logado: quais motores podem ser usados para criar conexões.
  app.get('/system/providers/available', async () => app.providers.available());

  app.get('/system/providers', { preHandler: atLeast('SUPER') }, async () => app.providers.describe());

  app.put('/system/providers/:name', { preHandler: atLeast('SUPER') }, async (req) => {
    const { name } = providerParam.parse(req.params);
    const body = providerBody.parse(req.body);
    await app.providers.save(name as (typeof PROVIDERS)[number], body);
    return (await app.providers.describe())[name];
  });
}
