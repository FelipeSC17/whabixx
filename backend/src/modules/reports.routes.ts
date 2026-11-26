import type { FastifyInstance } from 'fastify';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { atLeast, authenticate } from '../auth/guards.js';
import { notFound } from '../errors.js';
import { addDays, dayRange, localDate } from '../services/agenda.js';
import { getTenantSettings } from '../services/settings.js';
import { findReport, periodFrom, reportCatalog } from '../services/reports.js';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const optId = z.coerce.number().int().positive().optional();

/** Painel inicial, relatórios e registros de exclusão/alteração. */
export async function reportRoutes(app: FastifyInstance) {
  const { prisma } = app;
  app.addHook('preHandler', authenticate);
  const tzOf = async (tenantId: number) => (await getTenantSettings(prisma, tenantId)).businessHours.timezone || 'America/Sao_Paulo';

  app.get('/reports', { preHandler: atLeast('SUPERVISOR') }, async () => reportCatalog());

  app.get('/reports/:key', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
    const { key } = z.object({ key: z.string().max(60) }).parse(req.params);
    const def = findReport(key);
    if (!def) throw notFound('Relatório');
    const qs = z
      .object({ from: day.optional(), to: day.optional(), queueId: optId, userId: optId, connectionId: optId, pipelineId: optId, slaMinutes: z.coerce.number().int().min(1).max(1440).default(15) })
      .parse(req.query);
    const meta = { key: def.key, title: def.title, description: def.description, category: def.category, filters: def.filters };
    if (!def.run) return { ...meta, available: false, comingInStage: def.comingInStage, columns: [], rows: [] };
    const tz = await tzOf(req.user.tenantId);
    const { fromDay, toDay } = periodFrom(tz, qs.from, qs.to);
    const result = await def.run({
      prisma, tenantId: req.user.tenantId, tz, fromDay, toDay,
      from: dayRange(fromDay, tz).from, to: dayRange(toDay, tz).to,
      queueId: qs.queueId, userId: qs.userId, connectionId: qs.connectionId, pipelineId: qs.pipelineId, slaMinutes: qs.slaMinutes,
    });
    return { ...meta, available: true, period: { from: fromDay, to: toDay, timezone: tz }, ...result };
  });

  /** Painel inicial. Atendente vê os próprios números; supervisor vê a empresa. */
  app.get('/dashboard', async (req) => {
    const { days } = z.object({ days: z.coerce.number().int().refine((d) => [1, 7, 30].includes(d)).default(1) }).parse(req.query);
    const tenantId = req.user.tenantId;
    const mine = req.user.role === 'AGENT' ? req.user.sub : null;
    const tz = await tzOf(tenantId);
    const today = localDate(new Date(), tz);
    const from = dayRange(addDays(today, -(days - 1)), tz).from;
    const to = dayRange(today, tz).to;
    const chartDays = Math.max(days, 7);
    const chartFrom = dayRange(addDays(today, -(chartDays - 1)), tz).from;
    const own = mine ? Prisma.sql`AND t."userId" = ${mine}` : Prisma.empty;
    const base = Prisma.sql`t."tenantId" = ${tenantId} AND COALESCE(t."closeReason", '') <> 'Envio automático' ${own}`;
    const one = async <T = Record<string, unknown>>(sql: Prisma.Sql) => (await prisma.$queryRaw<T[]>(sql))[0];
    const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

    const [t, now, msgs, rating, contacts, deals, appts, overdue, series, queues, agents] = await Promise.all([
      one(Prisma.sql`SELECT count(*) FILTER (WHERE t."createdAt" >= ${from} AND t."createdAt" < ${to}) AS abertos,
          count(*) FILTER (WHERE t."closedAt" >= ${from} AND t."closedAt" < ${to}) AS encerrados,
          avg(extract(epoch FROM t."firstResponseAt" - t."createdAt")) FILTER (WHERE t."createdAt" >= ${from} AND t."createdAt" < ${to}) AS primeira,
          avg(extract(epoch FROM t."closedAt" - t."createdAt")) FILTER (WHERE t."closedAt" >= ${from} AND t."closedAt" < ${to}) AS resolucao
        FROM "Ticket" t WHERE ${base}`),
      one(Prisma.sql`SELECT count(*) FILTER (WHERE t.status = 'PENDING' AND t."botFlowId" IS NULL) AS aguardando, count(*) FILTER (WHERE t.status = 'OPEN') AS em_atendimento,
          count(*) FILTER (WHERE t."botFlowId" IS NOT NULL AND t.status <> 'CLOSED') AS chatbot
        FROM "Ticket" t WHERE t."tenantId" = ${tenantId} AND t.status <> 'CLOSED' ${mine ? Prisma.sql`AND (t."userId" = ${mine} OR t.status = 'PENDING')` : Prisma.empty}`),
      one(Prisma.sql`SELECT count(*) FILTER (WHERE NOT m."fromMe") AS recebidas, count(*) FILTER (WHERE m."fromMe") AS enviadas
        FROM "Message" m ${mine ? Prisma.sql`JOIN "Ticket" t ON t.id = m."ticketId" AND t."userId" = ${mine}` : Prisma.empty}
        WHERE m."tenantId" = ${tenantId} AND m."createdAt" >= ${from} AND m."createdAt" < ${to}`),
      one(Prisma.sql`SELECT avg(r.score) AS media, count(*) AS total FROM "Rating" r WHERE r."tenantId" = ${tenantId} AND r."createdAt" >= ${from} AND r."createdAt" < ${to} ${mine ? Prisma.sql`AND r."userId" = ${mine}` : Prisma.empty}`),
      prisma.contact.count({ where: { tenantId, createdAt: { gte: from, lt: to } } }),
      one(Prisma.sql`SELECT count(*) FILTER (WHERE s.kind = 'OPEN') AS abertos, COALESCE(sum(d.value) FILTER (WHERE s.kind = 'OPEN'), 0) AS valor_aberto,
          COALESCE(sum(d.value) FILTER (WHERE s.kind = 'WON' AND d."closedAt" >= ${from} AND d."closedAt" < ${to}), 0) AS valor_ganho
        FROM "Deal" d JOIN "PipelineStage" s ON s.id = d."stageId" WHERE d."tenantId" = ${tenantId} ${mine ? Prisma.sql`AND d."ownerId" = ${mine}` : Prisma.empty}`),
      prisma.appointment.count({ where: { tenantId, status: { not: 'CANCELED' }, startAt: { gte: dayRange(today, tz).from, lt: dayRange(today, tz).to }, ...(mine ? { userId: mine } : {}) } }),
      prisma.task.count({ where: { tenantId, done: false, dueAt: { lt: new Date() }, ...(mine ? { assigneeId: mine } : {}) } }),
      prisma.$queryRaw<{ dia: string; abertos: bigint; encerrados: bigint }[]>(Prisma.sql`
        SELECT d.dia,
          (SELECT count(*) FROM "Ticket" t WHERE ${base} AND to_char((t."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}::text, 'YYYY-MM-DD') = d.dia AND t."createdAt" >= ${chartFrom}) AS abertos,
          (SELECT count(*) FROM "Ticket" t WHERE ${base} AND to_char((t."closedAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}::text, 'YYYY-MM-DD') = d.dia AND t."closedAt" >= ${chartFrom}) AS encerrados
        FROM unnest(${Array.from({ length: chartDays }, (_, i) => addDays(today, i - chartDays + 1))}::text[]) AS d(dia) ORDER BY d.dia`),
      prisma.$queryRaw<{ fila: string; aguardando: bigint }[]>(Prisma.sql`
        SELECT COALESCE(qu.name, 'Sem fila') AS fila, count(*) AS aguardando FROM "Ticket" t LEFT JOIN "Queue" qu ON qu.id = t."queueId"
        WHERE t."tenantId" = ${tenantId} AND t.status = 'PENDING' AND t."botFlowId" IS NULL GROUP BY 1 ORDER BY aguardando DESC LIMIT 6`),
      mine
        ? Promise.resolve([])
        : prisma.$queryRaw<{ nome: string; encerrados: bigint; nota: unknown }[]>(Prisma.sql`
            SELECT u.name AS nome, count(t.id) AS encerrados, (SELECT avg(r.score) FROM "Rating" r WHERE r."userId" = u.id AND r."createdAt" >= ${from} AND r."createdAt" < ${to}) AS nota
            FROM "User" u LEFT JOIN "Ticket" t ON t."userId" = u.id AND t."closedAt" >= ${from} AND t."closedAt" < ${to}
            WHERE u."tenantId" = ${tenantId} AND u.role <> 'SUPER' AND u."isActive" GROUP BY u.id ORDER BY encerrados DESC, u.name LIMIT 5`),
    ]);
    const r = t as Record<string, unknown>;
    const nw = now as Record<string, unknown>;
    const m = msgs as Record<string, unknown>;
    const rt = rating as Record<string, unknown>;
    const dl = deals as Record<string, unknown>;
    return {
      scope: mine ? 'mine' : 'tenant',
      days,
      kpis: {
        abertos: num(r.abertos), encerrados: num(r.encerrados),
        primeiraResposta: r.primeira === null ? null : Math.round(Number(r.primeira)), resolucao: r.resolucao === null ? null : Math.round(Number(r.resolucao)),
        aguardando: num(nw.aguardando), emAtendimento: num(nw.em_atendimento), chatbot: num(nw.chatbot),
        recebidas: num(m.recebidas), enviadas: num(m.enviadas),
        nota: rt.media === null ? null : Math.round(Number(rt.media) * 10) / 10, avaliacoes: num(rt.total),
        novosContatos: contacts, negociosAbertos: num(dl.abertos), valorAberto: num(dl.valor_aberto), valorGanho: num(dl.valor_ganho),
        agendamentosHoje: appts, tarefasAtrasadas: overdue,
      },
      series: series.map((s) => ({ dia: s.dia, abertos: Number(s.abertos), encerrados: Number(s.encerrados) })),
      queues: queues.map((q) => ({ fila: q.fila, aguardando: Number(q.aguardando) })),
      agents: agents.map((a) => ({ nome: a.nome, encerrados: Number(a.encerrados), nota: a.nota === null ? null : Math.round(Number(a.nota) * 10) / 10 })),
    };
  });

  /** Registros de exclusão (DELETE) e alteração (UPDATE). */
  app.get('/audit-logs', { preHandler: atLeast('ADMIN') }, async (req) => {
    const qs = z
      .object({
        action: z.enum(['DELETE', 'UPDATE']),
        from: day.optional(), to: day.optional(),
        userId: optId, entity: z.string().max(60).optional(), search: z.string().trim().max(80).optional(),
        page: z.coerce.number().int().min(1).default(1),
      })
      .parse(req.query);
    const tz = await tzOf(req.user.tenantId);
    const { fromDay, toDay } = periodFrom(tz, qs.from, qs.to);
    const where: Prisma.AuditLogWhereInput = {
      tenantId: req.user.tenantId,
      action: qs.action,
      createdAt: { gte: dayRange(fromDay, tz).from, lt: dayRange(toDay, tz).to },
      ...(qs.userId ? { userId: qs.userId } : {}),
      ...(qs.entity ? { entity: qs.entity } : {}),
      ...(qs.search ? { label: { contains: qs.search, mode: 'insensitive' } } : {}),
    };
    const pageSize = 50;
    const [items, total, entities] = await Promise.all([
      prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (qs.page - 1) * pageSize, take: pageSize }),
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({ where: { tenantId: req.user.tenantId, action: qs.action }, distinct: ['entity'], select: { entity: true }, orderBy: { entity: 'asc' } }),
    ]);
    return { items, total, page: qs.page, pageSize, period: { from: fromDay, to: toDay }, entities: entities.map((e) => e.entity) };
  });
}
