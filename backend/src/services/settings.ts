import type { PrismaClient } from '@prisma/client';

/** Configurações por empresa, com valores padrão. */
export const settingDefaults = {
  ratingEnabled: false,
  ratingMessage:
    'Seu atendimento foi encerrado. Como você avalia o atendimento? Responda com uma nota de 1 a 5 (1 = ruim, 5 = excelente).',
  ratingThanks: 'Obrigado pela sua avaliação! 💜',
  requireCloseReason: false,
};
export type TenantSettings = typeof settingDefaults;

export async function getTenantSettings(prisma: PrismaClient, tenantId: number): Promise<TenantSettings> {
  const rows = await prisma.tenantSetting.findMany({ where: { tenantId } });
  const out: Record<string, unknown> = { ...settingDefaults };
  for (const r of rows) {
    if (!(r.key in settingDefaults)) continue;
    out[r.key] = typeof settingDefaults[r.key as keyof TenantSettings] === 'boolean' ? r.value === 'true' : r.value;
  }
  return out as TenantSettings;
}

export async function saveTenantSettings(prisma: PrismaClient, tenantId: number, data: Partial<TenantSettings>) {
  const entries = Object.entries(data).filter(([k, v]) => k in settingDefaults && v !== undefined);
  await prisma.$transaction(
    entries.map(([key, v]) =>
      prisma.tenantSetting.upsert({
        where: { tenantId_key: { tenantId, key } },
        create: { tenantId, key, value: String(v) },
        update: { value: String(v) },
      }),
    ),
  );
  return getTenantSettings(prisma, tenantId);
}
