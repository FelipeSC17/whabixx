import type { PrismaClient } from '@prisma/client';
import type { Cipher } from '../crypto.js';

/** Configurações da plataforma (JSON em SystemSetting), sempre com valores padrão. */
export async function getConfig<T extends object>(prisma: PrismaClient, key: string, defaults: T): Promise<T> {
  const row = await prisma.systemSetting.findUnique({ where: { key } });
  if (!row) return structuredClone(defaults);
  try {
    return { ...structuredClone(defaults), ...JSON.parse(row.value) };
  } catch {
    return structuredClone(defaults);
  }
}

export async function setConfig<T extends object>(prisma: PrismaClient, key: string, value: T) {
  const v = JSON.stringify(value);
  await prisma.systemSetting.upsert({ where: { key }, create: { key, value: v }, update: { value: v } });
  return value;
}

/** Segredos (chaves de API) ficam cifrados; nunca voltam inteiros para a tela. */
export async function getSecret(prisma: PrismaClient, cipher: Cipher, key: string) {
  const row = await prisma.systemSetting.findUnique({ where: { key } });
  return row ? cipher.decrypt(row.value) : null;
}
export async function setSecret(prisma: PrismaClient, cipher: Cipher, key: string, value: string | null) {
  if (!value) {
    await prisma.systemSetting.deleteMany({ where: { key } });
    return;
  }
  const enc = cipher.encrypt(value);
  await prisma.systemSetting.upsert({ where: { key }, create: { key, value: enc }, update: { value: enc } });
}
export const hasSecret = async (prisma: PrismaClient, key: string) => !!(await prisma.systemSetting.findUnique({ where: { key } }));
