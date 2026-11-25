import bcrypt from 'bcryptjs';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { atLeast, authenticate, canAssignRole } from '../auth/guards.js';
import { badRequest, forbidden, notFound, AppError } from '../errors.js';
import { publicUser } from './serializers.js';

const role = z.enum(['SUPER', 'ADMIN', 'SUPERVISOR', 'AGENT']);
const createBody = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().email().toLowerCase(),
  password: z.string().min(8).max(200),
  role: role.default('AGENT'),
  tenantId: z.number().int().positive().optional(), // só o SUPER usa
});
const updateBody = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  email: z.string().email().toLowerCase().optional(),
  password: z.string().min(8).max(200).optional(),
  role: role.optional(),
  isActive: z.boolean().optional(),
});
const idParam = z.object({ id: z.coerce.number().int().positive() });
const listQuery = z.object({ tenantId: z.coerce.number().int().positive().optional() });

export async function userRoutes(app: FastifyInstance) {
  const { prisma } = app;
  app.addHook('preHandler', authenticate);

  /** Empresa sobre a qual a ação acontece: a própria, ou outra se for SUPER. */
  const scopeTenant = (req: FastifyRequest, requested?: number) =>
    req.user.role === 'SUPER' && requested ? requested : req.user.tenantId;

  async function findInScope(req: FastifyRequest, id: number) {
    const where = req.user.role === 'SUPER' ? { id } : { id, tenantId: req.user.tenantId };
    const user = await prisma.user.findFirst({ where });
    if (!user) throw notFound('Usuário');
    return user;
  }

  // Lista mínima (id e nome) para qualquer usuário — usada em transferências de atendimento.
  app.get('/users/directory', async (req) =>
    prisma.user.findMany({
      where: { tenantId: req.user.tenantId, isActive: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    }),
  );

  app.get('/users', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
    const { tenantId } = listQuery.parse(req.query);
    const users = await prisma.user.findMany({
      where: { tenantId: scopeTenant(req, tenantId) },
      orderBy: { name: 'asc' },
    });
    return users.map(publicUser);
  });

  app.post('/users', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
    const body = createBody.parse(req.body);
    if (!canAssignRole(req.user.role, body.role)) throw forbidden('Você não pode criar usuários com esse perfil');
    const tenantId = scopeTenant(req, body.tenantId);
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, include: { plan: true, _count: { select: { users: true } } } });
    if (!tenant) throw notFound('Empresa');
    if (tenant._count.users >= tenant.plan.maxUsers) {
      throw badRequest('PLAN_USER_LIMIT', `O plano permite no máximo ${tenant.plan.maxUsers} usuários`);
    }
    if (await prisma.user.findUnique({ where: { email: body.email } })) {
      throw new AppError(409, 'EMAIL_IN_USE', 'Este e-mail já está cadastrado');
    }
    const user = await prisma.user.create({
      data: { tenantId, name: body.name, email: body.email, role: body.role, passwordHash: await bcrypt.hash(body.password, 10) },
    });
    return reply.code(201).send(publicUser(user));
  });

  app.put('/users/:id', { preHandler: atLeast('ADMIN') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const body = updateBody.parse(req.body);
    const target = await findInScope(req, id);
    if (!canAssignRole(req.user.role, target.role)) throw forbidden();
    if (body.role && !canAssignRole(req.user.role, body.role)) throw forbidden('Você não pode atribuir esse perfil');
    if (body.email && body.email !== target.email && (await prisma.user.findUnique({ where: { email: body.email } }))) {
      throw new AppError(409, 'EMAIL_IN_USE', 'Este e-mail já está cadastrado');
    }
    if (id === req.user.sub && (body.isActive === false || (body.role && body.role !== target.role))) {
      throw badRequest('SELF_CHANGE', 'Você não pode desativar nem mudar o próprio perfil');
    }
    const { password, ...rest } = body;
    const user = await prisma.user.update({
      where: { id },
      data: { ...rest, ...(password ? { passwordHash: await bcrypt.hash(password, 10) } : {}) },
    });
    if (password || body.isActive === false) {
      await prisma.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    return publicUser(user);
  });

  app.delete('/users/:id', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (id === req.user.sub) throw badRequest('SELF_DELETE', 'Você não pode remover o próprio usuário');
    const target = await findInScope(req, id);
    if (!canAssignRole(req.user.role, target.role)) throw forbidden();
    await prisma.user.delete({ where: { id } });
    return reply.code(204).send();
  });
}
