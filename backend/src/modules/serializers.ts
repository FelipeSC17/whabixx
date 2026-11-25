import type { Plan, Tenant, User } from '@prisma/client';

type UserWithTenant = User & { tenant?: (Tenant & { plan?: Plan }) | null };

/** Remove dados sensíveis antes de devolver um usuário pela API. */
export function publicUser(u: UserWithTenant) {
  const { passwordHash: _omit, tenant, ...rest } = u;
  return {
    ...rest,
    ...(tenant ? { tenant: { id: tenant.id, name: tenant.name, status: tenant.status, ...(tenant.plan ? { plan: tenant.plan } : {}) } } : {}),
  };
}
