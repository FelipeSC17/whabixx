import type { PrismaClient } from '@prisma/client';

export type Weekday = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';
export interface BusinessHours {
  enabled: boolean;
  timezone: string;
  /** Faixas "HH:MM"–"HH:MM" por dia da semana. Dia sem faixas = fechado. */
  week: Record<Weekday, [string, string][]>;
  message: string;
}
export type AutoAssign = 'off' | 'least_busy' | 'round_robin';

const weekdays: [string, string][] = [['08:00', '18:00']];

/** Configurações por empresa, com valores padrão. */
export const settingDefaults = {
  ratingEnabled: false,
  ratingMessage:
    'Seu atendimento foi encerrado. Como você avalia o atendimento? Responda com uma nota de 1 a 5 (1 = ruim, 5 = excelente).',
  ratingThanks: 'Obrigado pela sua avaliação! 💜',
  requireCloseReason: false,
  businessHours: {
    enabled: false,
    timezone: 'America/Sao_Paulo',
    week: { sun: [], mon: weekdays, tue: weekdays, wed: weekdays, thu: weekdays, fri: weekdays, sat: [] },
    message: 'Olá! No momento estamos fora do horário de atendimento. Assim que voltarmos, responderemos sua mensagem. 🙂',
  } as BusinessHours,
  autoAssign: 'off' as AutoAssign,
  /** Botão "Sugerir resposta" com IA no chat. */
  aiSuggestEnabled: false,
  /** Lembrete automático quando o cliente para de responder. */
  followUp: { enabled: false, afterMinutes: 120, message: 'Olá! Ainda posso te ajudar com algo? 🙂' },
  /** Uso interno do rodízio: último atendente que recebeu uma conversa. */
  lastAssignedUserId: 0,
};
export type TenantSettings = typeof settingDefaults;
type Key = keyof TenantSettings;

const encode = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
function decode(key: Key, raw: string) {
  if (typeof settingDefaults[key] === 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return settingDefaults[key];
  }
}

export async function getTenantSettings(prisma: PrismaClient, tenantId: number): Promise<TenantSettings> {
  const rows = await prisma.tenantSetting.findMany({ where: { tenantId } });
  const out: Record<string, unknown> = structuredClone(settingDefaults);
  for (const r of rows) if (r.key in settingDefaults) out[r.key] = decode(r.key as Key, r.value);
  return out as TenantSettings;
}

export async function saveTenantSettings(prisma: PrismaClient, tenantId: number, data: Partial<TenantSettings>) {
  const entries = Object.entries(data).filter(([k, v]) => k in settingDefaults && v !== undefined);
  await prisma.$transaction(
    entries.map(([key, v]) =>
      prisma.tenantSetting.upsert({
        where: { tenantId_key: { tenantId, key } },
        create: { tenantId, key, value: encode(v) },
        update: { value: encode(v) },
      }),
    ),
  );
  return getTenantSettings(prisma, tenantId);
}

/** Configurações sem os campos internos (para a API). */
export const publicSettings = ({ lastAssignedUserId: _l, ...rest }: TenantSettings) => rest;
