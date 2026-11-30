import bcrypt from 'bcryptjs';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AppError, forbidden, unauthorized } from '../errors.js';
import { authenticate } from '../auth/guards.js';
import { consumeRefreshToken, issueRefreshToken, revokeRefreshToken } from '../auth/tokens.js';
import { publicUser } from './serializers.js';
import { getConfig } from '../services/sysconfig.js';
import { PLATFORM_KEY, platformDefaults } from './saasadmin.routes.js';

const loginBody = z.object({ email: z.string().email().toLowerCase(), password: z.string().min(1) });
const refreshBody = z.object({ refreshToken: z.string().min(10) });
const signupBody = z.object({
  companyName: z.string().trim().min(2).max(120),
  name: z.string().trim().min(2).max(120),
  email: z.string().email().toLowerCase(),
  password: z.string().min(8).max(200),
  planId: z.number().int().positive().optional(),
  /** Código de indicação (programa de afiliados). */
  ref: z.string().trim().max(40).optional(),
});

const INVALID = 'E-mail ou senha inválidos';
// Hash fixo para gastar o mesmo tempo quando o e-mail não existe (evita descobrir e-mails pelo tempo de resposta).
const DUMMY_HASH = bcrypt.hashSync('dummy-password', 10);

export async function authRoutes(app: FastifyInstance) {
  const { prisma, config } = app;
  // Limites anti-força-bruta; nos testes automáticos os logins são muitos e seguidos.
  const limit = (max: number) => ({ rateLimit: { max: config.NODE_ENV === 'test' ? 10_000 : max, timeWindow: '1 minute' } });

  async function session(userId: number) {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { tenant: true } });
    const accessToken = app.jwt.sign(
      { sub: user.id, tenantId: user.tenantId, role: user.role },
      { expiresIn: config.ACCESS_TOKEN_TTL },
    );
    const refreshToken = await issueRefreshToken(prisma, user.id, config.REFRESH_TOKEN_DAYS);
    return { accessToken, refreshToken, user: publicUser(user) };
  }

  async function assertCanLogin(userId: number) {
    const user = await prisma.user.findUnique({ where: { id: userId }, include: { tenant: true } });
    if (!user || !user.isActive) throw unauthorized(INVALID);
    // Bloqueio por falta de pagamento: o admin ainda entra, mas só consegue usar o Financeiro.
    const billingLock = user.tenant.status === 'BLOCKED' && user.tenant.blockedReason === 'BILLING' && user.role === 'ADMIN';
    if (user.tenant.status !== 'ACTIVE' && user.role !== 'SUPER' && !billingLock) {
      throw new AppError(403, 'TENANT_BLOCKED', 'Empresa bloqueada ou inativa. Fale com o suporte.');
    }
  }

  app.post('/auth/login', { config: limit(10) }, async (req) => {
    const { email, password } = loginBody.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email } });
    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    const log = (success: boolean, reason?: string) =>
      prisma.loginEvent
        .create({ data: { email, userId: user?.id ?? null, success, reason: reason ?? null, ip: req.ip, userAgent: String(req.headers['user-agent'] ?? '').slice(0, 300) } })
        .catch(() => {});
    if (!user || !ok) {
      await log(false, user ? 'Senha incorreta' : 'E-mail não cadastrado');
      throw unauthorized(INVALID);
    }
    try {
      await assertCanLogin(user.id);
    } catch (e) {
      await log(false, e instanceof Error ? e.message.slice(0, 120) : 'Bloqueado');
      throw e;
    }
    await log(true);
    return session(user.id);
  });

  app.post('/auth/refresh', async (req) => {
    const { refreshToken } = refreshBody.parse(req.body);
    const userId = await consumeRefreshToken(prisma, refreshToken);
    if (!userId) throw unauthorized('Sessão expirada, entre novamente');
    await assertCanLogin(userId);
    return session(userId);
  });

  app.post('/auth/logout', { preHandler: authenticate }, async (req, reply) => {
    const { refreshToken } = refreshBody.parse(req.body);
    await revokeRefreshToken(prisma, refreshToken);
    return reply.code(204).send();
  });

  app.get('/auth/me', { preHandler: authenticate }, async (req) => {
    const user = await prisma.user.findUnique({ where: { id: req.user.sub }, include: { tenant: { include: { plan: true } } } });
    if (!user) throw unauthorized();
    return publicUser(user);
  });

  app.post('/auth/signup', { config: limit(5) }, async (req, reply) => {
    const platform = await getConfig(prisma, PLATFORM_KEY, platformDefaults);
    if (!config.SIGNUP_ENABLED || !platform.signupEnabled) throw forbidden('Cadastro desativado');
    const body = signupBody.parse(req.body);
    const wanted = body.planId ?? platform.signupPlanId ?? undefined;
    const plan =
      (wanted ? await prisma.plan.findFirst({ where: { id: wanted, isActive: true, ...(body.planId ? { isPublic: true } : {}) } }) : null) ??
      (body.planId ? null : await prisma.plan.findFirst({ where: { isPublic: true, isActive: true }, orderBy: { priceCents: 'asc' } }));
    if (!plan) throw new AppError(503, 'NO_PUBLIC_PLAN', 'Nenhum plano disponível para cadastro');
    if (await prisma.user.findUnique({ where: { email: body.email } })) {
      throw new AppError(409, 'EMAIL_IN_USE', 'Este e-mail já está cadastrado');
    }
    const passwordHash = await bcrypt.hash(body.password, 10);
    const tenant = await prisma.tenant.create({
      data: {
        name: body.companyName,
        planId: plan.id,
        // Teste grátis: o primeiro vencimento fica no fim do período de teste.
        dueDate: plan.priceCents > 0 ? new Date(Date.now() + plan.trialDays * 86400000) : null,
        referredById: body.ref ? (await prisma.tenant.findUnique({ where: { referralCode: body.ref.toUpperCase() }, select: { id: true } }))?.id ?? null : null,
        users: { create: { name: body.name, email: body.email, passwordHash, role: 'ADMIN' } },
      },
      include: { users: true },
    });
    return reply.code(201).send(await session(tenant.users[0].id));
  });
}
