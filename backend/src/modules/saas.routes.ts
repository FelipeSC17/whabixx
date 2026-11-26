import bcrypt from 'bcryptjs';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { atLeast, authenticate } from '../auth/guards.js';
import { AppError, notFound } from '../errors.js';
import { invalidateTenantCache } from '../auth/guards.js';

const planBody = z.object({
  name: z.string().trim().min(2).max(80),
  maxUsers: z.number().int().min(1),
  maxConnections: z.number().int().min(0),
  priceCents: z.number().int().min(0).default(0),
  trialDays: z.number().int().min(0).max(90).default(7),
  description: z.string().trim().max(300).nullable().optional(),
  isPublic: z.boolean().default(false),
  isActive: z.boolean().default(true),
  features: z.record(z.string(), z.unknown()).default({}),
});
const tenantCreate = z.object({
  name: z.string().trim().min(2).max(120),
  planId: z.number().int().positive(),
  dueDate: z.coerce.date().optional(),
  admin: z.object({
    name: z.string().trim().min(2).max(120),
    email: z.string().email().toLowerCase(),
    password: z.string().min(8).max(200),
  }),
});
const tenantUpdate = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  planId: z.number().int().positive().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'BLOCKED']).optional(),
  dueDate: z.coerce.date().nullable().optional(),
});
const idParam = z.object({ id: z.coerce.number().int().positive() });

export async function saasRoutes(app: FastifyInstance) {
  const { prisma } = app;

  // Público: usado na tela de cadastro.
  app.get('/plans/public', async () =>
    prisma.plan.findMany({ where: { isPublic: true, isActive: true }, orderBy: { priceCents: 'asc' } }),
  );

  app.register(async (admin) => {
    admin.addHook('preHandler', authenticate);
    admin.addHook('preHandler', atLeast('SUPER'));

    admin.get('/plans', async () => prisma.plan.findMany({ orderBy: { id: 'asc' } }));

    admin.post('/plans', async (req, reply) => {
      const data = planBody.parse(req.body);
      return reply.code(201).send(await prisma.plan.create({ data: { ...data, features: data.features as object } }));
    });

    admin.put('/plans/:id', async (req) => {
      const { id } = idParam.parse(req.params);
      const data = planBody.partial().parse(req.body);
      if (!(await prisma.plan.findUnique({ where: { id } }))) throw notFound('Plano');
      return prisma.plan.update({ where: { id }, data: { ...data, features: data.features as object | undefined } });
    });

    admin.get('/tenants', async () => {
      const tenants = await prisma.tenant.findMany({
        orderBy: { id: 'asc' },
        include: { plan: true, _count: { select: { users: true } } },
      });
      return tenants.map(({ _count, ...t }) => ({ ...t, userCount: _count.users }));
    });

    admin.post('/tenants', async (req, reply) => {
      const body = tenantCreate.parse(req.body);
      if (!(await prisma.plan.findUnique({ where: { id: body.planId } }))) throw notFound('Plano');
      if (await prisma.user.findUnique({ where: { email: body.admin.email } })) {
        throw new AppError(409, 'EMAIL_IN_USE', 'Este e-mail já está cadastrado');
      }
      const tenant = await prisma.tenant.create({
        data: {
          name: body.name,
          planId: body.planId,
          dueDate: body.dueDate,
          users: {
            create: {
              name: body.admin.name,
              email: body.admin.email,
              role: 'ADMIN',
              passwordHash: await bcrypt.hash(body.admin.password, 10),
            },
          },
        },
        include: { plan: true },
      });
      return reply.code(201).send(tenant);
    });

    admin.put('/tenants/:id', async (req) => {
      const { id } = idParam.parse(req.params);
      const data = tenantUpdate.parse(req.body);
      if (!(await prisma.tenant.findUnique({ where: { id } }))) throw notFound('Empresa');
      if (data.planId && !(await prisma.plan.findUnique({ where: { id: data.planId } }))) throw notFound('Plano');
      const tenant = await prisma.tenant.update({
        where: { id },
        // Mudança manual de situação pelo suporte: bloqueio é MANUAL; reativar limpa o motivo.
        data: { ...data, ...(data.status ? { blockedReason: data.status === 'ACTIVE' ? null : 'MANUAL' } : {}) },
        include: { plan: true },
      });
      invalidateTenantCache(id);
      if (data.status && data.status !== 'ACTIVE') {
        await prisma.refreshToken.updateMany({
          where: { user: { tenantId: id }, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return tenant;
    });
  });
}
