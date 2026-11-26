import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Role } from '@prisma/client';
import { AppError, forbidden, unauthorized } from '../errors.js';

export interface AuthUser {
  sub: number;
  tenantId: number;
  role: Role;
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: AuthUser;
    user: AuthUser;
  }
}

// Situação da empresa em memória por alguns segundos (evita uma consulta a cada requisição).
const tenantCache = new Map<number, { status: string; reason: string | null; at: number }>();
export const invalidateTenantCache = (tenantId?: number) => (tenantId ? tenantCache.delete(tenantId) : tenantCache.clear());

/** Com a empresa bloqueada por falta de pagamento, só isto continua funcionando (para conseguir pagar). */
const BILLING_OPEN = ['/billing', '/auth/', '/announcements', '/help'];

export async function authenticate(req: FastifyRequest, _reply: FastifyReply) {
  try {
    await req.jwtVerify();
  } catch {
    throw unauthorized();
  }
  if (req.user.role === 'SUPER') return;
  let t = tenantCache.get(req.user.tenantId);
  if (!t || Date.now() - t.at > 10_000) {
    const row = await req.server.prisma.tenant.findUnique({ where: { id: req.user.tenantId }, select: { status: true, blockedReason: true } });
    t = { status: row?.status ?? 'INACTIVE', reason: row?.blockedReason ?? null, at: Date.now() };
    tenantCache.set(req.user.tenantId, t);
  }
  if (t.status === 'ACTIVE') return;
  const url = req.routeOptions.url ?? '';
  if (t.reason === 'BILLING') {
    if (req.user.role === 'ADMIN' && BILLING_OPEN.some((p) => url.startsWith(p))) return;
    throw new AppError(402, 'PAYMENT_REQUIRED', 'Acesso suspenso por falta de pagamento. O administrador da empresa pode regularizar em Financeiro.');
  }
  throw new AppError(403, 'TENANT_BLOCKED', 'Empresa bloqueada ou inativa. Fale com o suporte.');
}

/** Hierarquia: SUPER > ADMIN > SUPERVISOR > AGENT */
const rank: Record<Role, number> = { AGENT: 1, SUPERVISOR: 2, ADMIN: 3, SUPER: 4 };

export const atLeast = (role: Role) => async (req: FastifyRequest) => {
  if (rank[req.user.role] < rank[role]) throw forbidden();
};

export const canAssignRole = (actor: Role, target: Role) =>
  actor === 'SUPER' || (rank[actor] > rank[target] || (actor === 'ADMIN' && target === 'ADMIN'));
