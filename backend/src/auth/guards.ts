import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Role } from '@prisma/client';
import { forbidden, unauthorized } from '../errors.js';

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

export async function authenticate(req: FastifyRequest, _reply: FastifyReply) {
  try {
    await req.jwtVerify();
  } catch {
    throw unauthorized();
  }
}

/** Hierarquia: SUPER > ADMIN > SUPERVISOR > AGENT */
const rank: Record<Role, number> = { AGENT: 1, SUPERVISOR: 2, ADMIN: 3, SUPER: 4 };

export const atLeast = (role: Role) => async (req: FastifyRequest) => {
  if (rank[req.user.role] < rank[role]) throw forbidden();
};

export const canAssignRole = (actor: Role, target: Role) =>
  actor === 'SUPER' || (rank[actor] > rank[target] || (actor === 'ADMIN' && target === 'ADMIN'));
