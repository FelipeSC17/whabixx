import { z } from 'zod';

export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
export type WeekdayKey = (typeof WEEKDAYS)[number];

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use o formato HH:MM');
const windowSchema = z.tuple([hhmm, hhmm]).refine(([a, b]) => a < b, 'O fim precisa ser depois do início');
export const availabilitySchema = z.object(
  Object.fromEntries(WEEKDAYS.map((d) => [d, z.array(windowSchema).max(6).default([])])) as Record<WeekdayKey, z.ZodDefault<z.ZodArray<typeof windowSchema>>>,
);
export type Availability = z.infer<typeof availabilitySchema>;

export const defaultAvailability = (): Availability => ({
  sun: [],
  mon: [['09:00', '12:00'], ['13:00', '18:00']],
  tue: [['09:00', '12:00'], ['13:00', '18:00']],
  wed: [['09:00', '12:00'], ['13:00', '18:00']],
  thu: [['09:00', '12:00'], ['13:00', '18:00']],
  fri: [['09:00', '12:00'], ['13:00', '18:00']],
  sat: [],
});

/** Diferença (ms) entre o relógio local do fuso e o UTC naquele instante. */
function tzOffset(at: number, tz: string) {
  const p = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(at));
  const g = (t: string) => Number(p.find((x) => x.type === t)?.value);
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - Math.floor(at / 1000) * 1000;
}

/** "2026-12-01" + "09:30" no fuso `tz` → instante UTC. */
export function zonedTime(date: string, time: string, tz: string) {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let t = guess - tzOffset(guess, tz);
  const off2 = tzOffset(t, tz);
  if (guess - off2 !== t) t = guess - off2;
  return new Date(t);
}

/** Data local (YYYY-MM-DD) de um instante no fuso. */
export const localDate = (at: Date, tz: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);

export const addDays = (date: string, n: number) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/** Começo e fim (UTC) de um dia local. */
export const dayRange = (date: string, tz: string) => ({ from: zonedTime(date, '00:00', tz), to: zonedTime(addDays(date, 1), '00:00', tz) });

type Busy = { startAt: Date; endAt: Date };
type PageLike = { availability: unknown; timezone: string; durationMin: number; minNoticeHours: number; maxDaysAhead: number };

/** Horários livres da página de agendamento, agrupados por dia local. */
export function computeSlots(page: PageLike, busy: Busy[], now = new Date()) {
  const av = availabilitySchema.parse(page.availability ?? {});
  const dur = page.durationMin * 60_000;
  const earliest = now.getTime() + page.minNoticeHours * 3_600_000;
  const today = localDate(now, page.timezone);
  const days: { date: string; slots: string[] }[] = [];
  for (let i = 0; i <= page.maxDaysAhead; i++) {
    const date = addDays(today, i);
    const [y, m, d] = date.split('-').map(Number);
    const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    const slots: string[] = [];
    for (const [start, end] of av[wd]) {
      const endT = zonedTime(date, end, page.timezone).getTime();
      for (let t = zonedTime(date, start, page.timezone).getTime(); t + dur <= endT; t += dur) {
        if (t < earliest) continue;
        if (busy.some((b) => b.startAt.getTime() < t + dur && b.endAt.getTime() > t)) continue;
        slots.push(new Date(t).toISOString());
      }
    }
    if (slots.length) days.push({ date, slots });
  }
  return days;
}

/** Normaliza telefone digitado: só dígitos; número brasileiro sem DDI ganha 55. */
export function normalizePhone(raw: string) {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

export const formatLocal = (at: Date, tz: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: tz, dateStyle: 'short', timeStyle: 'short' }).format(at);
