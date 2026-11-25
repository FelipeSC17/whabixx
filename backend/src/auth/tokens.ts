import { createHash, randomBytes } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';

export const hashToken = (raw: string) => createHash('sha256').update(raw).digest('hex');

export async function issueRefreshToken(prisma: PrismaClient, userId: number, days: number) {
  const raw = randomBytes(48).toString('base64url');
  await prisma.refreshToken.create({
    data: { userId, tokenHash: hashToken(raw), expiresAt: new Date(Date.now() + days * 86_400_000) },
  });
  return raw;
}

/** Valida e consome (rotação) um refresh token. Devolve o userId ou null. */
export async function consumeRefreshToken(prisma: PrismaClient, raw: string) {
  const found = await prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(raw) } });
  if (!found || found.revokedAt || found.expiresAt < new Date()) return null;
  const { count } = await prisma.refreshToken.updateMany({
    where: { id: found.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return count === 1 ? found.userId : null;
}

export async function revokeRefreshToken(prisma: PrismaClient, raw: string) {
  await prisma.refreshToken.updateMany({
    where: { tokenHash: hashToken(raw), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
