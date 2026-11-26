import type { FastifyInstance, FastifyRequest } from 'fastify';
import { Prisma, type AppointmentStatus, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { atLeast, authenticate } from '../auth/guards.js';
import { AppError, badRequest, notFound } from '../errors.js';
import { availabilitySchema, computeSlots, dayRange, defaultAvailability, formatLocal, localDate, normalizePhone } from '../services/agenda.js';
import { getTenantSettings } from '../services/settings.js';
import { personalize, sendToContact } from '../services/scheduler.js';

const idParam = z.object({ id: z.coerce.number().int().positive() });
const optId = z.number().int().positive().nullable().optional();
const STATUSES = ['SCHEDULED', 'CONFIRMED', 'CHECKED_IN', 'DONE', 'NO_SHOW', 'CANCELED'] as const;
/** Situações que ocupam o horário. */
const ACTIVE: AppointmentStatus[] = ['SCHEDULED', 'CONFIRMED', 'CHECKED_IN', 'DONE'];

const appointmentBody = z
  .object({
    title: z.string().trim().min(1).max(120),
    startAt: z.coerce.date(),
    endAt: z.coerce.date().optional(),
    durationMin: z.number().int().min(5).max(24 * 60).optional(),
    contactId: optId,
    userId: optId,
    notes: z.string().max(4000).nullable().optional(),
    reminderHours: z.number().int().min(0).max(168).default(0),
  })
  .transform((b) => ({ ...b, endAt: b.endAt ?? new Date(b.startAt.getTime() + (b.durationMin ?? 30) * 60_000) }))
  .refine((b) => b.endAt > b.startAt, 'O fim precisa ser depois do início');

const slug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use só letras minúsculas, números e hífen')
  .min(3)
  .max(60);
const pageBody = z.object({
  slug,
  title: z.string().trim().min(1).max(80),
  description: z.string().max(1000).nullable().optional(),
  durationMin: z.number().int().min(5).max(480).default(30),
  availability: availabilitySchema.default(defaultAvailability),
  timezone: z.string().min(3).max(60).default('America/Sao_Paulo'),
  minNoticeHours: z.number().int().min(0).max(720).default(2),
  maxDaysAhead: z.number().int().min(1).max(180).default(30),
  userId: optId,
  reminderHours: z.number().int().min(0).max(168).default(24),
  active: z.boolean().default(true),
});

const apptInclude = {
  contact: { select: { id: true, name: true, number: true } },
  user: { select: { id: true, name: true } },
  bookingPage: { select: { id: true, title: true } },
} satisfies Prisma.AppointmentInclude;

/** Já existe compromisso ativo desse profissional que se sobrepõe ao horário? */
async function overlaps(db: Prisma.TransactionClient | PrismaClient, w: { tenantId: number; userId?: number | null; bookingPageId?: number | null; startAt: Date; endAt: Date; ignoreId?: number }) {
  if (!w.userId && !w.bookingPageId) return false;
  const n = await db.appointment.count({
    where: {
      tenantId: w.tenantId,
      status: { in: ACTIVE },
      startAt: { lt: w.endAt },
      endAt: { gt: w.startAt },
      ...(w.userId ? { userId: w.userId } : { bookingPageId: w.bookingPageId }),
      ...(w.ignoreId ? { id: { not: w.ignoreId } } : {}),
    },
  });
  return n > 0;
}
const slotTaken = () => new AppError(409, 'SLOT_TAKEN', 'Este horário já está ocupado');

const tenantTz = async (prisma: PrismaClient, tenantId: number) => (await getTenantSettings(prisma, tenantId)).businessHours.timezone || 'America/Sao_Paulo';

/** Agenda interna, recepção e páginas de agendamento. */
export async function agendaRoutes(app: FastifyInstance) {
  const { prisma } = app;
  app.addHook('preHandler', authenticate);
  const tid = (req: FastifyRequest) => req.user.tenantId;
  const emit = (tenantId: number, payload: unknown) => app.realtime.toTenant(tenantId, 'appointment:update', payload);

  async function checkRefs(tenantId: number, r: { contactId?: number | null; userId?: number | null }) {
    if (r.contactId && !(await prisma.contact.findFirst({ where: { id: r.contactId, tenantId } }))) throw notFound('Contato');
    if (r.userId && !(await prisma.user.findFirst({ where: { id: r.userId, tenantId } }))) throw notFound('Usuário');
  }

  app.get('/appointments', async (req) => {
    const q = z.object({ from: z.coerce.date(), to: z.coerce.date(), userId: z.coerce.number().int().positive().optional() }).parse(req.query);
    if (q.to.getTime() - q.from.getTime() > 100 * 86_400_000) throw badRequest('RANGE', 'Período muito longo');
    return prisma.appointment.findMany({
      where: { tenantId: tid(req), startAt: { lt: q.to }, endAt: { gt: q.from }, ...(q.userId ? { userId: q.userId } : {}) },
      orderBy: { startAt: 'asc' },
      include: apptInclude,
    });
  });

  app.post('/appointments', async (req, reply) => {
    const { durationMin: _d, ...data } = appointmentBody.parse(req.body);
    await checkRefs(tid(req), data);
    if (await overlaps(prisma, { tenantId: tid(req), ...data })) throw slotTaken();
    const a = await prisma.appointment.create({ data: { ...data, tenantId: tid(req) }, include: apptInclude });
    emit(tid(req), a);
    return reply.code(201).send(a);
  });

  const getAppt = async (id: number, tenantId: number) => {
    const a = await prisma.appointment.findFirst({ where: { id, tenantId } });
    if (!a) throw notFound('Agendamento');
    return a;
  };

  app.put('/appointments/:id', async (req) => {
    const { id } = idParam.parse(req.params);
    const { durationMin: _d, ...data } = appointmentBody.parse(req.body);
    const cur = await getAppt(id, tid(req));
    await checkRefs(tid(req), data);
    if (await overlaps(prisma, { tenantId: tid(req), ...data, bookingPageId: cur.bookingPageId, ignoreId: id })) throw slotTaken();
    const moved = cur.startAt.getTime() !== data.startAt.getTime();
    const a = await prisma.appointment.update({ where: { id }, data: { ...data, ...(moved ? { reminderSentAt: null } : {}) }, include: apptInclude });
    emit(tid(req), a);
    return a;
  });

  app.post('/appointments/:id/status', async (req) => {
    const { id } = idParam.parse(req.params);
    const { status } = z.object({ status: z.enum(STATUSES) }).parse(req.body);
    await getAppt(id, tid(req));
    const a = await prisma.appointment.update({ where: { id }, data: { status }, include: apptInclude });
    emit(tid(req), a);
    return a;
  });

  app.delete('/appointments/:id', async (req, reply) => {
    const { id } = idParam.parse(req.params);
    await getAppt(id, tid(req));
    await prisma.appointment.delete({ where: { id } });
    emit(tid(req), { id, deleted: true });
    return reply.code(204).send();
  });

  /** Um dia da agenda (recepção e relatório do dia), no fuso da empresa. */
  app.get('/agenda/day', async (req) => {
    const tz = await tenantTz(prisma, tid(req));
    const { date } = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).parse(req.query);
    const day = date ?? localDate(new Date(), tz);
    const { from, to } = dayRange(day, tz);
    const items = await prisma.appointment.findMany({
      where: { tenantId: tid(req), startAt: { gte: from, lt: to } },
      orderBy: { startAt: 'asc' },
      include: apptInclude,
    });
    const byStatus = Object.fromEntries(STATUSES.map((s) => [s, items.filter((a) => a.status === s).length]));
    const people = new Map<string, { userId: number | null; name: string; total: number; done: number; noShow: number; canceled: number }>();
    for (const a of items) {
      const key = String(a.userId ?? 0);
      const p = people.get(key) ?? { userId: a.userId, name: a.user?.name ?? 'Sem profissional', total: 0, done: 0, noShow: 0, canceled: 0 };
      p.total++;
      if (a.status === 'DONE' || a.status === 'CHECKED_IN') p.done++;
      if (a.status === 'NO_SHOW') p.noShow++;
      if (a.status === 'CANCELED') p.canceled++;
      people.set(key, p);
    }
    const counted = items.length - byStatus.CANCELED;
    return {
      date: day,
      timezone: tz,
      items,
      summary: {
        total: items.length,
        byStatus,
        attendanceRate: counted ? Math.round(((byStatus.DONE + byStatus.CHECKED_IN) / counted) * 100) : 0,
        bySource: { manual: items.filter((a) => a.source === 'manual').length, link: items.filter((a) => a.source === 'link').length },
        byUser: [...people.values()].sort((a, b) => b.total - a.total),
      },
    };
  });

  // ---------------- Páginas de agendamento ----------------
  app.get('/booking-pages', { preHandler: atLeast('SUPERVISOR') }, async (req) =>
    prisma.bookingPage.findMany({
      where: { tenantId: tid(req) },
      orderBy: { id: 'asc' },
      include: { user: { select: { id: true, name: true } }, _count: { select: { appointments: true } } },
    }),
  );

  const slugFree = async (s: string, ignoreId?: number) => {
    const other = await prisma.bookingPage.findUnique({ where: { slug: s } });
    if (other && other.id !== ignoreId) throw new AppError(409, 'SLUG_TAKEN', 'Este endereço já está em uso, escolha outro');
  };

  app.post('/booking-pages', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
    const data = pageBody.parse(req.body);
    await checkRefs(tid(req), data);
    await slugFree(data.slug);
    return reply.code(201).send(await prisma.bookingPage.create({ data: { ...data, tenantId: tid(req) } }));
  });

  app.put('/booking-pages/:id', { preHandler: atLeast('ADMIN') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const data = pageBody.parse(req.body);
    if (!(await prisma.bookingPage.findFirst({ where: { id, tenantId: tid(req) } }))) throw notFound('Página de agendamento');
    await checkRefs(tid(req), data);
    await slugFree(data.slug, id);
    return prisma.bookingPage.update({ where: { id }, data });
  });

  app.delete('/booking-pages/:id', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!(await prisma.bookingPage.findFirst({ where: { id, tenantId: tid(req) } }))) throw notFound('Página de agendamento');
    await prisma.bookingPage.delete({ where: { id } });
    return reply.code(204).send();
  });
}

/** Página pública /agendar/:slug — sem login. */
export async function publicBookingRoutes(app: FastifyInstance) {
  const { prisma, config } = app;
  const limit = (max: number) => ({ rateLimit: { max: config.NODE_ENV === 'test' ? 10_000 : max, timeWindow: '1 minute' } });
  const slugParam = z.object({ slug: z.string().max(80) });

  const getPage = async (s: string) => {
    const page = await prisma.bookingPage.findUnique({ where: { slug: s.toLowerCase() }, include: { tenant: { select: { name: true, status: true } } } });
    if (!page || !page.active || page.tenant.status !== 'ACTIVE') throw notFound('Página de agendamento');
    return page;
  };
  const busyFor = (page: { id: number; tenantId: number; userId: number | null; maxDaysAhead: number }, db: Prisma.TransactionClient | PrismaClient = prisma) =>
    db.appointment.findMany({
      where: {
        tenantId: page.tenantId,
        status: { in: ACTIVE },
        endAt: { gt: new Date() },
        startAt: { lt: new Date(Date.now() + (page.maxDaysAhead + 2) * 86_400_000) },
        ...(page.userId ? { userId: page.userId } : { bookingPageId: page.id }),
      },
      select: { startAt: true, endAt: true },
    });

  app.get('/public/booking/:slug', { config: limit(60) }, async (req) => {
    const page = await getPage(slugParam.parse(req.params).slug);
    return {
      title: page.title,
      description: page.description,
      company: page.tenant.name,
      durationMin: page.durationMin,
      timezone: page.timezone,
      days: computeSlots(page, await busyFor(page)),
    };
  });

  app.post('/public/booking/:slug', { config: limit(10) }, async (req, reply) => {
    const page = await getPage(slugParam.parse(req.params).slug);
    const body = z
      .object({
        name: z.string().trim().min(2).max(80),
        phone: z.string().trim().min(8).max(25),
        startAt: z.coerce.date(),
        notes: z.string().trim().max(500).optional(),
      })
      .parse(req.body);
    const number = normalizePhone(body.phone);
    if (number.length < 12 || number.length > 15) throw badRequest('BAD_PHONE', 'Informe o WhatsApp com DDD');
    const startAt = body.startAt;
    const endAt = new Date(startAt.getTime() + page.durationMin * 60_000);

    const appt = await prisma.$transaction(
      async (tx) => {
        const free = computeSlots(page, await busyFor(page, tx)).some((d) => d.slots.includes(startAt.toISOString()));
        if (!free) throw new AppError(409, 'SLOT_TAKEN', 'Este horário não está mais disponível, escolha outro');
        const contact = await tx.contact.upsert({
          where: { tenantId_number: { tenantId: page.tenantId, number } },
          update: {},
          create: { tenantId: page.tenantId, number, name: body.name },
        });
        return tx.appointment.create({
          data: {
            tenantId: page.tenantId,
            title: page.title,
            startAt,
            endAt,
            contactId: contact.id,
            userId: page.userId,
            bookingPageId: page.id,
            notes: body.notes || null,
            source: 'link',
            reminderHours: page.reminderHours,
          },
          include: { contact: true },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    app.realtime.toTenant(page.tenantId, 'appointment:update', { id: appt.id });
    // Confirmação pelo WhatsApp, se a empresa tiver número conectado (não impede o agendamento).
    const conn = await prisma.connection.findFirst({ where: { tenantId: page.tenantId, status: 'CONNECTED' }, orderBy: [{ isDefault: 'desc' }, { id: 'asc' }] });
    let confirmationSent = false;
    if (conn && appt.contact) {
      const text = personalize(`Olá {{primeiro_nome}}! Seu horário "${page.title}" está marcado para ${formatLocal(startAt, page.timezone)}. Até lá! 💜`, appt.contact);
      confirmationSent = await sendToContact(app, conn, appt.contact, text, 'Agenda')
        .then(() => true)
        .catch((e) => {
          app.log.warn({ err: e }, 'falha ao confirmar agendamento');
          return false;
        });
    }
    return reply.code(201).send({ id: appt.id, startAt: appt.startAt, endAt: appt.endAt, title: appt.title, confirmationSent });
  });
}
