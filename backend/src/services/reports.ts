import { Prisma, type PrismaClient } from '@prisma/client';
import { addDays, localDate } from './agenda.js';

export type ColType = 'text' | 'number' | 'money' | 'percent' | 'duration' | 'date' | 'datetime' | 'rating';
export interface Column { key: string; label: string; type?: ColType }
export interface Kpi { label: string; value: number | string | null; type?: ColType }
export interface ReportResult {
  columns: Column[];
  rows: Record<string, unknown>[];
  chart?: { type: 'bar' | 'line'; x: string; series: string[] };
  kpis?: Kpi[];
}
export type Filter = 'period' | 'queue' | 'user' | 'connection' | 'pipeline' | 'sla';
export interface Ctx {
  prisma: PrismaClient;
  tenantId: number;
  tz: string;
  from: Date;
  to: Date;
  fromDay: string;
  toDay: string;
  queueId?: number;
  userId?: number;
  connectionId?: number;
  pipelineId?: number;
  slaMinutes: number;
}
interface ReportDef {
  key: string;
  title: string;
  category: string;
  description: string;
  filters: Filter[];
  /** Etapa em que fica disponível, quando ainda não existe. */
  comingInStage?: number;
  run?: (c: Ctx) => Promise<ReportResult>;
}

// ---------------- utilidades ----------------

/** Converte bigint/Decimal do Postgres em número. */
const n = (v: unknown) => (v === null || v === undefined ? null : typeof v === 'bigint' ? Number(v) : typeof v === 'object' && v && 'toNumber' in v ? (v as { toNumber(): number }).toNumber() : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v);
const clean = (rows: Record<string, unknown>[]) => rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Date ? v : n(v)])));
const q = async (c: Ctx, sql: Prisma.Sql) => clean(await c.prisma.$queryRaw<Record<string, unknown>[]>(sql));
const pct = (part: number, total: number) => (total ? Math.round((part / total) * 1000) / 10 : 0);
const round = (v: unknown) => (v === null || v === undefined ? null : Math.round(Number(v)));

/** Dia local (YYYY-MM-DD) de uma coluna de data, no fuso da empresa. */
const dayOf = (col: string, c: Ctx) => Prisma.sql`to_char((${Prisma.raw(col)} AT TIME ZONE 'UTC') AT TIME ZONE ${c.tz}::text, 'YYYY-MM-DD')`;
const between = (col: string, c: Ctx) => Prisma.sql`${Prisma.raw(col)} >= ${c.from} AND ${Prisma.raw(col)} < ${c.to}`;

/** Filtro padrão de atendimentos (empresa, fila, atendente, conexão; ignora conversas criadas só para envios automáticos). */
const ticketWhere = (c: Ctx, a = 't') =>
  Prisma.sql`${Prisma.raw(`${a}."tenantId"`)} = ${c.tenantId}
    AND COALESCE(${Prisma.raw(`${a}."closeReason"`)}, '') <> 'Envio automático'
    ${c.queueId ? Prisma.sql`AND ${Prisma.raw(`${a}."queueId"`)} = ${c.queueId}` : Prisma.empty}
    ${c.userId ? Prisma.sql`AND ${Prisma.raw(`${a}."userId"`)} = ${c.userId}` : Prisma.empty}
    ${c.connectionId ? Prisma.sql`AND ${Prisma.raw(`${a}."connectionId"`)} = ${c.connectionId}` : Prisma.empty}`;

/** Todos os dias do período, para gráficos sem buracos. */
function daysOf(c: Ctx) {
  const out: string[] = [];
  for (let d = c.fromDay; d <= c.toDay && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}
function fillDays(c: Ctx, rows: Record<string, unknown>[], keys: string[]) {
  const by = new Map(rows.map((r) => [r.dia as string, r]));
  return daysOf(c).map((dia) => ({ dia, ...Object.fromEntries(keys.map((k) => [k, Number(by.get(dia)?.[k] ?? 0)])) }));
}
const sum = (rows: Record<string, unknown>[], k: string) => rows.reduce((s, r) => s + Number(r[k] ?? 0), 0);

const DDD_UF: Record<string, string> = Object.fromEntries(
  Object.entries({
    SP: '11 12 13 14 15 16 17 18 19', RJ: '21 22 24', ES: '27 28', MG: '31 32 33 34 35 37 38', PR: '41 42 43 44 45 46', SC: '47 48 49',
    RS: '51 53 54 55', DF: '61', GO: '62 64', TO: '63', MT: '65 66', MS: '67', AC: '68', RO: '69', BA: '71 73 74 75 77', SE: '79',
    PE: '81 87', AL: '82', PB: '83', RN: '84', CE: '85 88', PI: '86 89', PA: '91 93 94', AM: '92 97', RR: '95', AP: '96', MA: '98 99',
  }).flatMap(([uf, ddds]) => ddds.split(' ').map((d) => [d, uf])),
);

// ---------------- relatórios ----------------

const reports: ReportDef[] = [
  // ===== Atendimento =====
  {
    key: 'atendimentos-por-dia', category: 'Atendimento', title: 'Atendimentos por dia',
    description: 'Quantos atendimentos foram abertos e encerrados em cada dia.', filters: ['period', 'queue', 'user', 'connection'],
    async run(c) {
      const opened = await q(c, Prisma.sql`SELECT ${dayOf('t."createdAt"', c)} AS dia, count(*) AS abertos FROM "Ticket" t WHERE ${ticketWhere(c)} AND ${between('t."createdAt"', c)} GROUP BY 1`);
      const closed = await q(c, Prisma.sql`SELECT ${dayOf('t."closedAt"', c)} AS dia, count(*) AS encerrados FROM "Ticket" t WHERE ${ticketWhere(c)} AND ${between('t."closedAt"', c)} GROUP BY 1`);
      const rows = fillDays(c, [...opened, ...closed].reduce<Record<string, unknown>[]>((acc, r) => {
        const cur = acc.find((x) => x.dia === r.dia);
        if (cur) Object.assign(cur, r); else acc.push({ ...r });
        return acc;
      }, []), ['abertos', 'encerrados']);
      return {
        columns: [{ key: 'dia', label: 'Dia', type: 'date' }, { key: 'abertos', label: 'Abertos', type: 'number' }, { key: 'encerrados', label: 'Encerrados', type: 'number' }],
        rows, chart: { type: 'line', x: 'dia', series: ['abertos', 'encerrados'] },
        kpis: [{ label: 'Abertos', value: sum(rows, 'abertos'), type: 'number' }, { label: 'Encerrados', value: sum(rows, 'encerrados'), type: 'number' }],
      };
    },
  },
  {
    key: 'atendimentos-por-fila', category: 'Atendimento', title: 'Atendimentos por fila',
    description: 'Volume, tempo até a primeira resposta e tempo até encerrar, por fila.', filters: ['period', 'user', 'connection'],
    async run(c) {
      const rows = await q(c, Prisma.sql`
        SELECT COALESCE(qu.name, 'Sem fila') AS fila, count(*) AS total, count(*) FILTER (WHERE t.status = 'CLOSED') AS encerrados,
          avg(extract(epoch FROM t."firstResponseAt" - t."createdAt")) AS primeira, avg(extract(epoch FROM t."closedAt" - t."createdAt")) AS resolucao
        FROM "Ticket" t LEFT JOIN "Queue" qu ON qu.id = t."queueId"
        WHERE ${ticketWhere(c)} AND ${between('t."createdAt"', c)} GROUP BY 1 ORDER BY total DESC`);
      return {
        columns: [{ key: 'fila', label: 'Fila' }, { key: 'total', label: 'Atendimentos', type: 'number' }, { key: 'encerrados', label: 'Encerrados', type: 'number' },
          { key: 'primeira', label: '1ª resposta (média)', type: 'duration' }, { key: 'resolucao', label: 'Tempo até encerrar (média)', type: 'duration' }],
        rows: rows.map((r) => ({ ...r, primeira: round(r.primeira), resolucao: round(r.resolucao) })),
        chart: { type: 'bar', x: 'fila', series: ['total', 'encerrados'] },
      };
    },
  },
  {
    key: 'desempenho-atendentes', category: 'Atendimento', title: 'Desempenho por atendente',
    description: 'Atendimentos, encerramentos, mensagens enviadas, tempos médios e nota de cada atendente.', filters: ['period', 'user'],
    async run(c) {
      const rows = await q(c, Prisma.sql`
        SELECT u.name AS atendente,
          (SELECT count(*) FROM "Ticket" t WHERE t."userId" = u.id AND ${between('t."createdAt"', c)}) AS atendimentos,
          (SELECT count(*) FROM "Ticket" t WHERE t."userId" = u.id AND ${between('t."closedAt"', c)}) AS encerrados,
          (SELECT count(*) FROM "Message" m WHERE m."userId" = u.id AND ${between('m."createdAt"', c)}) AS mensagens,
          (SELECT avg(extract(epoch FROM t."firstResponseAt" - t."createdAt")) FROM "Ticket" t WHERE t."userId" = u.id AND ${between('t."createdAt"', c)}) AS primeira,
          (SELECT avg(extract(epoch FROM t."closedAt" - t."createdAt")) FROM "Ticket" t WHERE t."userId" = u.id AND ${between('t."closedAt"', c)}) AS resolucao,
          (SELECT avg(r.score) FROM "Rating" r WHERE r."userId" = u.id AND ${between('r."createdAt"', c)}) AS nota
        FROM "User" u WHERE u."tenantId" = ${c.tenantId} AND u.role <> 'SUPER' ${c.userId ? Prisma.sql`AND u.id = ${c.userId}` : Prisma.empty}
        ORDER BY encerrados DESC, atendimentos DESC, u.name`);
      return {
        columns: [{ key: 'atendente', label: 'Atendente' }, { key: 'atendimentos', label: 'Atendimentos', type: 'number' }, { key: 'encerrados', label: 'Encerrados', type: 'number' },
          { key: 'mensagens', label: 'Mensagens enviadas', type: 'number' }, { key: 'primeira', label: '1ª resposta (média)', type: 'duration' },
          { key: 'resolucao', label: 'Tempo até encerrar', type: 'duration' }, { key: 'nota', label: 'Nota média', type: 'rating' }],
        rows: rows.map((r) => ({ ...r, primeira: round(r.primeira), resolucao: round(r.resolucao), nota: r.nota === null ? null : Math.round(Number(r.nota) * 10) / 10 })),
        chart: { type: 'bar', x: 'atendente', series: ['encerrados'] },
      };
    },
  },
  {
    key: 'atendimentos-por-conexao', category: 'Atendimento', title: 'Atendimentos por conexão',
    description: 'Volume de atendimentos em cada número de WhatsApp.', filters: ['period', 'queue', 'user'],
    async run(c) {
      const rows = await q(c, Prisma.sql`
        SELECT COALESCE(cn.name, 'Conexão removida') AS conexao, count(*) AS total, count(*) FILTER (WHERE t.status = 'CLOSED') AS encerrados,
          avg(extract(epoch FROM t."firstResponseAt" - t."createdAt")) AS primeira
        FROM "Ticket" t LEFT JOIN "Connection" cn ON cn.id = t."connectionId"
        WHERE ${ticketWhere(c)} AND ${between('t."createdAt"', c)} GROUP BY 1 ORDER BY total DESC`);
      return {
        columns: [{ key: 'conexao', label: 'Conexão' }, { key: 'total', label: 'Atendimentos', type: 'number' }, { key: 'encerrados', label: 'Encerrados', type: 'number' }, { key: 'primeira', label: '1ª resposta (média)', type: 'duration' }],
        rows: rows.map((r) => ({ ...r, primeira: round(r.primeira) })), chart: { type: 'bar', x: 'conexao', series: ['total'] },
      };
    },
  },
  {
    key: 'situacao-atual', category: 'Atendimento', title: 'Situação agora',
    description: 'Retrato do momento: aguardando, em atendimento e com chatbot, por fila.', filters: ['connection'],
    async run(c) {
      const rows = await q(c, Prisma.sql`
        SELECT COALESCE(qu.name, 'Sem fila') AS fila,
          count(*) FILTER (WHERE t.status = 'PENDING' AND t."botFlowId" IS NULL) AS aguardando,
          count(*) FILTER (WHERE t.status = 'OPEN') AS em_atendimento,
          count(*) FILTER (WHERE t."botFlowId" IS NOT NULL) AS chatbot,
          min(t."lastMessageAt") FILTER (WHERE t.status = 'PENDING' AND t."botFlowId" IS NULL) AS mais_antigo
        FROM "Ticket" t LEFT JOIN "Queue" qu ON qu.id = t."queueId"
        WHERE ${ticketWhere(c)} AND t.status <> 'CLOSED' GROUP BY 1 ORDER BY aguardando DESC`);
      return {
        columns: [{ key: 'fila', label: 'Fila' }, { key: 'aguardando', label: 'Aguardando', type: 'number' }, { key: 'em_atendimento', label: 'Em atendimento', type: 'number' },
          { key: 'chatbot', label: 'Com chatbot', type: 'number' }, { key: 'mais_antigo', label: 'Espera mais antiga desde', type: 'datetime' }],
        rows, chart: { type: 'bar', x: 'fila', series: ['aguardando', 'em_atendimento'] },
        kpis: [{ label: 'Aguardando', value: sum(rows, 'aguardando') }, { label: 'Em atendimento', value: sum(rows, 'em_atendimento') }, { label: 'Com chatbot', value: sum(rows, 'chatbot') }],
      };
    },
  },
  {
    key: 'sla-primeira-resposta', category: 'Atendimento', title: 'SLA de primeira resposta',
    description: 'Quantos atendimentos receberam a primeira resposta humana dentro do prazo combinado.', filters: ['period', 'queue', 'user', 'connection', 'sla'],
    async run(c) {
      const rows = await q(c, Prisma.sql`
        SELECT COALESCE(qu.name, 'Sem fila') AS fila, count(*) AS total, count(t."firstResponseAt") AS respondidos,
          count(*) FILTER (WHERE t."firstResponseAt" IS NOT NULL AND t."firstResponseAt" - t."createdAt" <= make_interval(mins => ${c.slaMinutes}::int)) AS no_prazo,
          avg(extract(epoch FROM t."firstResponseAt" - t."createdAt")) AS media
        FROM "Ticket" t LEFT JOIN "Queue" qu ON qu.id = t."queueId"
        WHERE ${ticketWhere(c)} AND ${between('t."createdAt"', c)} GROUP BY 1 ORDER BY total DESC`);
      const out = rows.map((r) => ({ ...r, sem_resposta: Number(r.total) - Number(r.respondidos), taxa: pct(Number(r.no_prazo), Number(r.total)), media: round(r.media) }));
      const total = sum(out, 'total');
      return {
        columns: [{ key: 'fila', label: 'Fila' }, { key: 'total', label: 'Atendimentos', type: 'number' }, { key: 'no_prazo', label: `Respondidos em até ${c.slaMinutes} min`, type: 'number' },
          { key: 'sem_resposta', label: 'Sem resposta', type: 'number' }, { key: 'media', label: '1ª resposta (média)', type: 'duration' }, { key: 'taxa', label: 'Dentro do SLA', type: 'percent' }],
        rows: out, chart: { type: 'bar', x: 'fila', series: ['taxa'] },
        kpis: [{ label: 'Dentro do SLA', value: pct(sum(out, 'no_prazo'), total), type: 'percent' }, { label: 'Atendimentos', value: total }, { label: 'Ainda sem resposta', value: sum(out, 'sem_resposta') }],
      };
    },
  },
  {
    key: 'motivos-encerramento', category: 'Atendimento', title: 'Motivos de encerramento',
    description: 'Por que os atendimentos foram encerrados.', filters: ['period', 'queue', 'user', 'connection'],
    async run(c) {
      const rows = await q(c, Prisma.sql`SELECT COALESCE(NULLIF(t."closeReason", ''), 'Sem motivo informado') AS motivo, count(*) AS total
        FROM "Ticket" t WHERE ${ticketWhere(c)} AND ${between('t."closedAt"', c)} GROUP BY 1 ORDER BY total DESC`);
      const total = sum(rows, 'total');
      return {
        columns: [{ key: 'motivo', label: 'Motivo' }, { key: 'total', label: 'Encerramentos', type: 'number' }, { key: 'parte', label: '% do total', type: 'percent' }],
        rows: rows.map((r) => ({ ...r, parte: pct(Number(r.total), total) })), chart: { type: 'bar', x: 'motivo', series: ['total'] },
      };
    },
  },
  {
    key: 'avaliacoes', category: 'Atendimento', title: 'Avaliações dos clientes',
    description: 'Notas de 1 a 5 dadas pelos clientes ao fim do atendimento, por atendente.', filters: ['period', 'user'],
    async run(c) {
      const rows = await q(c, Prisma.sql`
        SELECT COALESCE(u.name, 'Sem atendente') AS atendente, count(*) AS total, avg(r.score) AS media,
          count(*) FILTER (WHERE r.score = 1) AS n1, count(*) FILTER (WHERE r.score = 2) AS n2, count(*) FILTER (WHERE r.score = 3) AS n3,
          count(*) FILTER (WHERE r.score = 4) AS n4, count(*) FILTER (WHERE r.score = 5) AS n5
        FROM "Rating" r LEFT JOIN "User" u ON u.id = r."userId"
        WHERE r."tenantId" = ${c.tenantId} AND ${between('r."createdAt"', c)} ${c.userId ? Prisma.sql`AND r."userId" = ${c.userId}` : Prisma.empty}
        GROUP BY 1 ORDER BY media DESC`);
      const out: Record<string, unknown>[] = rows.map((r) => ({ ...r, media: Math.round(Number(r.media) * 10) / 10 }));
      const total = sum(out, 'total');
      const avg = total ? Math.round((out.reduce((s, r) => s + Number(r.media) * Number(r.total), 0) / total) * 10) / 10 : null;
      return {
        columns: [{ key: 'atendente', label: 'Atendente' }, { key: 'total', label: 'Avaliações', type: 'number' }, { key: 'media', label: 'Nota média', type: 'rating' },
          ...[1, 2, 3, 4, 5].map((s) => ({ key: `n${s}`, label: `Nota ${s}`, type: 'number' as const }))],
        rows: out, chart: { type: 'bar', x: 'atendente', series: ['media'] },
        kpis: [{ label: 'Nota média', value: avg, type: 'rating' }, { label: 'Avaliações', value: total }],
      };
    },
  },
  {
    key: 'lista-atendimentos', category: 'Atendimento', title: 'Lista de atendimentos',
    description: 'Todos os atendimentos do período, linha a linha, para conferir ou exportar.', filters: ['period', 'queue', 'user', 'connection'],
    async run(c) {
      const rows = await q(c, Prisma.sql`
        SELECT t.id AS protocolo, ct.name AS contato, ct.number AS numero, qu.name AS fila, u.name AS atendente, cn.name AS conexao,
          CASE t.status WHEN 'PENDING' THEN 'Aguardando' WHEN 'OPEN' THEN 'Em atendimento' ELSE 'Encerrado' END AS situacao,
          t."createdAt" AS aberto, extract(epoch FROM t."firstResponseAt" - t."createdAt") AS primeira, t."closedAt" AS encerrado,
          extract(epoch FROM t."closedAt" - t."createdAt") AS duracao, t."closeReason" AS motivo, r.score AS nota
        FROM "Ticket" t JOIN "Contact" ct ON ct.id = t."contactId" LEFT JOIN "Queue" qu ON qu.id = t."queueId" LEFT JOIN "User" u ON u.id = t."userId"
        LEFT JOIN "Connection" cn ON cn.id = t."connectionId" LEFT JOIN "Rating" r ON r."ticketId" = t.id
        WHERE ${ticketWhere(c)} AND ${between('t."createdAt"', c)} ORDER BY t."createdAt" DESC LIMIT 2000`);
      return {
        columns: [{ key: 'protocolo', label: 'Nº' }, { key: 'contato', label: 'Contato' }, { key: 'numero', label: 'WhatsApp' }, { key: 'fila', label: 'Fila' },
          { key: 'atendente', label: 'Atendente' }, { key: 'conexao', label: 'Conexão' }, { key: 'situacao', label: 'Situação' }, { key: 'aberto', label: 'Aberto em', type: 'datetime' },
          { key: 'primeira', label: '1ª resposta', type: 'duration' }, { key: 'encerrado', label: 'Encerrado em', type: 'datetime' }, { key: 'duracao', label: 'Duração', type: 'duration' },
          { key: 'motivo', label: 'Motivo' }, { key: 'nota', label: 'Nota', type: 'rating' }],
        rows: rows.map((r) => ({ ...r, primeira: round(r.primeira), duracao: round(r.duracao) })),
      };
    },
  },
  // ===== Mensagens =====
  {
    key: 'mensagens-por-dia', category: 'Mensagens', title: 'Mensagens por dia',
    description: 'Mensagens recebidas dos clientes e enviadas pela empresa em cada dia.', filters: ['period', 'connection'],
    async run(c) {
      const rows = fillDays(c, await q(c, Prisma.sql`
        SELECT ${dayOf('m."createdAt"', c)} AS dia, count(*) FILTER (WHERE NOT m."fromMe") AS recebidas, count(*) FILTER (WHERE m."fromMe") AS enviadas
        FROM "Message" m JOIN "Ticket" t ON t.id = m."ticketId"
        WHERE m."tenantId" = ${c.tenantId} AND ${between('m."createdAt"', c)} ${c.connectionId ? Prisma.sql`AND t."connectionId" = ${c.connectionId}` : Prisma.empty}
        GROUP BY 1`), ['recebidas', 'enviadas']);
      return {
        columns: [{ key: 'dia', label: 'Dia', type: 'date' }, { key: 'recebidas', label: 'Recebidas', type: 'number' }, { key: 'enviadas', label: 'Enviadas', type: 'number' }],
        rows, chart: { type: 'line', x: 'dia', series: ['recebidas', 'enviadas'] },
        kpis: [{ label: 'Recebidas', value: sum(rows, 'recebidas') }, { label: 'Enviadas', value: sum(rows, 'enviadas') }],
      };
    },
  },
  {
    key: 'mensagens-por-hora', category: 'Mensagens', title: 'Horários de pico',
    description: 'Em que horas do dia os clientes mais mandam mensagem — ajuda a montar a escala.', filters: ['period', 'connection'],
    async run(c) {
      const rows = await q(c, Prisma.sql`
        SELECT extract(hour FROM (m."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${c.tz}::text)::int AS hora,
          count(*) FILTER (WHERE NOT m."fromMe") AS recebidas, count(*) FILTER (WHERE m."fromMe") AS enviadas
        FROM "Message" m JOIN "Ticket" t ON t.id = m."ticketId"
        WHERE m."tenantId" = ${c.tenantId} AND ${between('m."createdAt"', c)} ${c.connectionId ? Prisma.sql`AND t."connectionId" = ${c.connectionId}` : Prisma.empty}
        GROUP BY 1`);
      const out = Array.from({ length: 24 }, (_, h) => {
        const r = rows.find((x) => Number(x.hora) === h);
        return { hora: `${String(h).padStart(2, '0')}h`, recebidas: Number(r?.recebidas ?? 0), enviadas: Number(r?.enviadas ?? 0) };
      });
      const peak = out.reduce((a, b) => (b.recebidas > a.recebidas ? b : a), out[0]);
      return {
        columns: [{ key: 'hora', label: 'Hora' }, { key: 'recebidas', label: 'Recebidas', type: 'number' }, { key: 'enviadas', label: 'Enviadas', type: 'number' }],
        rows: out, chart: { type: 'bar', x: 'hora', series: ['recebidas'] },
        kpis: [{ label: 'Hora de pico', value: peak.recebidas ? peak.hora : '—' }, { label: 'Recebidas no pico', value: peak.recebidas }],
      };
    },
  },
  // ===== Contatos =====
  {
    key: 'contatos-novos', category: 'Contatos', title: 'Novos contatos por dia',
    description: 'Quantas pessoas novas entraram em contato a cada dia.', filters: ['period'],
    async run(c) {
      const rows = fillDays(c, await q(c, Prisma.sql`SELECT ${dayOf('"createdAt"', c)} AS dia, count(*) AS novos FROM "Contact" WHERE "tenantId" = ${c.tenantId} AND ${between('"createdAt"', c)} GROUP BY 1`), ['novos']);
      return { columns: [{ key: 'dia', label: 'Dia', type: 'date' }, { key: 'novos', label: 'Novos contatos', type: 'number' }], rows, chart: { type: 'bar', x: 'dia', series: ['novos'] }, kpis: [{ label: 'Novos no período', value: sum(rows, 'novos') }] };
    },
  },
  {
    key: 'contatos-por-estado', category: 'Contatos', title: 'Contatos por estado',
    description: 'De onde são seus contatos, pelo DDD do número.', filters: [],
    async run(c) {
      const rows = await q(c, Prisma.sql`SELECT CASE WHEN number LIKE '55%' AND length(number) IN (12, 13) THEN substring(number, 3, 2) ELSE 'XX' END AS ddd, count(*) AS total
        FROM "Contact" WHERE "tenantId" = ${c.tenantId} GROUP BY 1`);
      const by = new Map<string, number>();
      for (const r of rows) {
        const uf = r.ddd === 'XX' ? 'Outros países' : DDD_UF[r.ddd as string] ?? 'DDD inválido';
        by.set(uf, (by.get(uf) ?? 0) + Number(r.total));
      }
      const total = [...by.values()].reduce((a, b) => a + b, 0);
      const out = [...by.entries()].map(([estado, qtd]) => ({ estado, total: qtd, parte: pct(qtd, total) })).sort((a, b) => b.total - a.total);
      return { columns: [{ key: 'estado', label: 'Estado' }, { key: 'total', label: 'Contatos', type: 'number' }, { key: 'parte', label: '% do total', type: 'percent' }], rows: out, chart: { type: 'bar', x: 'estado', series: ['total'] } };
    },
  },
  {
    key: 'contatos-por-etiqueta', category: 'Contatos', title: 'Contatos por etiqueta',
    description: 'Quantos contatos têm cada etiqueta.', filters: [],
    async run(c) {
      const tags = await c.prisma.tag.findMany({ where: { tenantId: c.tenantId }, include: { _count: { select: { contacts: true } } }, orderBy: { name: 'asc' } });
      const rows = tags.map((t) => ({ etiqueta: t.name, total: t._count.contacts })).sort((a, b) => b.total - a.total);
      return { columns: [{ key: 'etiqueta', label: 'Etiqueta' }, { key: 'total', label: 'Contatos', type: 'number' }], rows, chart: { type: 'bar', x: 'etiqueta', series: ['total'] } };
    },
  },
  {
    key: 'contatos-mais-ativos', category: 'Contatos', title: 'Contatos mais ativos',
    description: 'Os 50 contatos que mais abriram atendimentos no período.', filters: ['period', 'queue', 'connection'],
    async run(c) {
      const rows = await q(c, Prisma.sql`
        SELECT ct.name AS contato, ct.number AS numero, count(DISTINCT t.id) AS atendimentos,
          (SELECT count(*) FROM "Message" m JOIN "Ticket" t2 ON t2.id = m."ticketId" WHERE t2."contactId" = ct.id AND NOT m."fromMe" AND ${between('m."createdAt"', c)}) AS mensagens
        FROM "Contact" ct JOIN "Ticket" t ON t."contactId" = ct.id
        WHERE ${ticketWhere(c)} AND ${between('t."createdAt"', c)} GROUP BY ct.id ORDER BY atendimentos DESC, mensagens DESC LIMIT 50`);
      return { columns: [{ key: 'contato', label: 'Contato' }, { key: 'numero', label: 'WhatsApp' }, { key: 'atendimentos', label: 'Atendimentos', type: 'number' }, { key: 'mensagens', label: 'Mensagens enviadas', type: 'number' }], rows };
    },
  },
  // ===== CRM =====
  {
    key: 'funil-por-etapa', category: 'CRM e tarefas', title: 'Funil por etapa',
    description: 'Quantos cartões e quanto dinheiro há em cada etapa do funil agora.', filters: ['pipeline', 'user'],
    async run(c) {
      const pipeline = c.pipelineId
        ? await c.prisma.pipeline.findFirst({ where: { id: c.pipelineId, tenantId: c.tenantId } })
        : await c.prisma.pipeline.findFirst({ where: { tenantId: c.tenantId }, orderBy: [{ position: 'asc' }, { id: 'asc' }] });
      if (!pipeline) return { columns: [], rows: [] };
      const rows = await q(c, Prisma.sql`
        SELECT s.name AS etapa, s.kind AS tipo, count(d.id) AS cartoes, COALESCE(sum(d.value), 0) AS valor
        FROM "PipelineStage" s LEFT JOIN "Deal" d ON d."stageId" = s.id ${c.userId ? Prisma.sql`AND d."ownerId" = ${c.userId}` : Prisma.empty}
        WHERE s."pipelineId" = ${pipeline.id} GROUP BY s.id ORDER BY s.position`);
      const kindLabel: Record<string, string> = { OPEN: 'Em andamento', WON: 'Ganho', LOST: 'Perdido' };
      const out: Record<string, unknown>[] = rows.map((r) => ({ ...r, tipo: kindLabel[r.tipo as string] ?? r.tipo }));
      return {
        columns: [{ key: 'etapa', label: 'Etapa' }, { key: 'tipo', label: 'Tipo' }, { key: 'cartoes', label: 'Cartões', type: 'number' }, { key: 'valor', label: 'Valor', type: 'money' }],
        rows: out, chart: { type: 'bar', x: 'etapa', series: ['valor'] },
        kpis: [{ label: 'Funil', value: pipeline.name }, { label: 'Em andamento', value: out.filter((r) => r.tipo === 'Em andamento').reduce((s, r) => s + Number(r.valor), 0), type: 'money' }],
      };
    },
  },
  {
    key: 'negocios-por-responsavel', category: 'CRM e tarefas', title: 'Negócios ganhos e perdidos',
    description: 'Resultado de cada responsável: ganhos e perdidos no período e o que ainda está em aberto.', filters: ['period', 'pipeline', 'user'],
    async run(c) {
      const rows = await q(c, Prisma.sql`
        SELECT COALESCE(u.name, 'Sem responsável') AS responsavel,
          count(*) FILTER (WHERE s.kind = 'WON' AND ${between('d."closedAt"', c)}) AS ganhos,
          COALESCE(sum(d.value) FILTER (WHERE s.kind = 'WON' AND ${between('d."closedAt"', c)}), 0) AS valor_ganho,
          count(*) FILTER (WHERE s.kind = 'LOST' AND ${between('d."closedAt"', c)}) AS perdidos,
          count(*) FILTER (WHERE s.kind = 'OPEN') AS abertos,
          COALESCE(sum(d.value) FILTER (WHERE s.kind = 'OPEN'), 0) AS valor_aberto
        FROM "Deal" d JOIN "PipelineStage" s ON s.id = d."stageId" LEFT JOIN "User" u ON u.id = d."ownerId"
        WHERE d."tenantId" = ${c.tenantId} ${c.pipelineId ? Prisma.sql`AND d."pipelineId" = ${c.pipelineId}` : Prisma.empty} ${c.userId ? Prisma.sql`AND d."ownerId" = ${c.userId}` : Prisma.empty}
        GROUP BY 1 ORDER BY valor_ganho DESC`);
      const out = rows.map((r) => ({ ...r, taxa: pct(Number(r.ganhos), Number(r.ganhos) + Number(r.perdidos)) }));
      return {
        columns: [{ key: 'responsavel', label: 'Responsável' }, { key: 'ganhos', label: 'Ganhos', type: 'number' }, { key: 'valor_ganho', label: 'Valor ganho', type: 'money' },
          { key: 'perdidos', label: 'Perdidos', type: 'number' }, { key: 'taxa', label: 'Taxa de ganho', type: 'percent' }, { key: 'abertos', label: 'Em aberto', type: 'number' }, { key: 'valor_aberto', label: 'Valor em aberto', type: 'money' }],
        rows: out, chart: { type: 'bar', x: 'responsavel', series: ['valor_ganho'] },
        kpis: [{ label: 'Valor ganho', value: sum(out, 'valor_ganho'), type: 'money' }, { label: 'Negócios ganhos', value: sum(out, 'ganhos') }, { label: 'Taxa de ganho', value: pct(sum(out, 'ganhos'), sum(out, 'ganhos') + sum(out, 'perdidos')), type: 'percent' }],
      };
    },
  },
  {
    key: 'tarefas-por-responsavel', category: 'CRM e tarefas', title: 'Tarefas por responsável',
    description: 'Tarefas abertas, atrasadas e concluídas no período, por pessoa.', filters: ['period', 'user'],
    async run(c) {
      const now = new Date();
      const rows = await q(c, Prisma.sql`
        SELECT COALESCE(u.name, 'Sem responsável') AS responsavel,
          count(*) FILTER (WHERE NOT tk.done) AS abertas, count(*) FILTER (WHERE NOT tk.done AND tk."dueAt" < ${now}) AS atrasadas,
          count(*) FILTER (WHERE tk.done AND ${between('tk."doneAt"', c)}) AS concluidas, count(*) FILTER (WHERE ${between('tk."createdAt"', c)}) AS criadas
        FROM "Task" tk LEFT JOIN "User" u ON u.id = tk."assigneeId"
        WHERE tk."tenantId" = ${c.tenantId} ${c.userId ? Prisma.sql`AND tk."assigneeId" = ${c.userId}` : Prisma.empty} GROUP BY 1 ORDER BY atrasadas DESC, abertas DESC`);
      return {
        columns: [{ key: 'responsavel', label: 'Responsável' }, { key: 'abertas', label: 'Abertas', type: 'number' }, { key: 'atrasadas', label: 'Atrasadas', type: 'number' },
          { key: 'concluidas', label: 'Concluídas no período', type: 'number' }, { key: 'criadas', label: 'Criadas no período', type: 'number' }],
        rows, chart: { type: 'bar', x: 'responsavel', series: ['abertas', 'atrasadas'] },
        kpis: [{ label: 'Atrasadas', value: sum(rows, 'atrasadas') }, { label: 'Concluídas no período', value: sum(rows, 'concluidas') }],
      };
    },
  },
  // ===== Agenda =====
  {
    key: 'agenda-por-dia', category: 'Agenda', title: 'Agendamentos por dia',
    description: 'Agendados, atendidos, faltas e cancelamentos em cada dia.', filters: ['period', 'user'],
    async run(c) {
      const rows = fillDays(c, await q(c, Prisma.sql`
        SELECT ${dayOf('a."startAt"', c)} AS dia, count(*) AS total, count(*) FILTER (WHERE a.status IN ('DONE', 'CHECKED_IN')) AS atendidos,
          count(*) FILTER (WHERE a.status = 'NO_SHOW') AS faltas, count(*) FILTER (WHERE a.status = 'CANCELED') AS cancelados
        FROM "Appointment" a WHERE a."tenantId" = ${c.tenantId} AND ${between('a."startAt"', c)} ${c.userId ? Prisma.sql`AND a."userId" = ${c.userId}` : Prisma.empty} GROUP BY 1`),
      ['total', 'atendidos', 'faltas', 'cancelados']);
      const base = sum(rows, 'total') - sum(rows, 'cancelados');
      return {
        columns: [{ key: 'dia', label: 'Dia', type: 'date' }, { key: 'total', label: 'Agendados', type: 'number' }, { key: 'atendidos', label: 'Atendidos', type: 'number' }, { key: 'faltas', label: 'Faltas', type: 'number' }, { key: 'cancelados', label: 'Cancelados', type: 'number' }],
        rows, chart: { type: 'bar', x: 'dia', series: ['atendidos', 'faltas'] },
        kpis: [{ label: 'Agendados', value: sum(rows, 'total') }, { label: 'Comparecimento', value: pct(sum(rows, 'atendidos'), base), type: 'percent' }, { label: 'Faltas', value: sum(rows, 'faltas') }],
      };
    },
  },
  {
    key: 'agenda-por-profissional', category: 'Agenda', title: 'Agenda por profissional',
    description: 'Agendamentos e comparecimento de cada profissional.', filters: ['period'],
    async run(c) {
      const rows = await q(c, Prisma.sql`
        SELECT COALESCE(u.name, 'Sem profissional') AS profissional, count(*) AS total, count(*) FILTER (WHERE a.status IN ('DONE', 'CHECKED_IN')) AS atendidos,
          count(*) FILTER (WHERE a.status = 'NO_SHOW') AS faltas, count(*) FILTER (WHERE a.status = 'CANCELED') AS cancelados
        FROM "Appointment" a LEFT JOIN "User" u ON u.id = a."userId" WHERE a."tenantId" = ${c.tenantId} AND ${between('a."startAt"', c)} GROUP BY 1 ORDER BY total DESC`);
      return {
        columns: [{ key: 'profissional', label: 'Profissional' }, { key: 'total', label: 'Agendados', type: 'number' }, { key: 'atendidos', label: 'Atendidos', type: 'number' },
          { key: 'faltas', label: 'Faltas', type: 'number' }, { key: 'cancelados', label: 'Cancelados', type: 'number' }, { key: 'comparecimento', label: 'Comparecimento', type: 'percent' }],
        rows: rows.map((r) => ({ ...r, comparecimento: pct(Number(r.atendidos), Number(r.total) - Number(r.cancelados)) })), chart: { type: 'bar', x: 'profissional', series: ['total'] },
      };
    },
  },
  {
    key: 'agenda-por-origem', category: 'Agenda', title: 'Origem dos agendamentos',
    description: 'Quanto vem do link de agendamento e quanto a equipe marca.', filters: ['period', 'user'],
    async run(c) {
      const rows = await q(c, Prisma.sql`
        SELECT CASE a.source WHEN 'link' THEN 'Link de agendamento' ELSE 'Marcado pela equipe' END AS origem, count(*) AS total,
          count(*) FILTER (WHERE a.status IN ('DONE', 'CHECKED_IN')) AS atendidos, count(*) FILTER (WHERE a.status = 'NO_SHOW') AS faltas
        FROM "Appointment" a WHERE a."tenantId" = ${c.tenantId} AND ${between('a."startAt"', c)} ${c.userId ? Prisma.sql`AND a."userId" = ${c.userId}` : Prisma.empty} GROUP BY 1`);
      return { columns: [{ key: 'origem', label: 'Origem' }, { key: 'total', label: 'Agendamentos', type: 'number' }, { key: 'atendidos', label: 'Atendidos', type: 'number' }, { key: 'faltas', label: 'Faltas', type: 'number' }], rows, chart: { type: 'bar', x: 'origem', series: ['total'] } };
    },
  },
  // ===== Automação e envios =====
  {
    key: 'distribuicao-automatica', category: 'Automação e envios', title: 'Distribuição automática',
    description: 'Quantos atendimentos a distribuição automática entregou para cada atendente.', filters: ['period', 'user'],
    async run(c) {
      const rows = await q(c, Prisma.sql`
        SELECT u.name AS atendente, count(*) AS total, count(*) FILTER (WHERE l.mode = 'round_robin') AS rodizio, count(*) FILTER (WHERE l.mode = 'least_busy') AS menos_ocupado
        FROM "AssignmentLog" l JOIN "User" u ON u.id = l."userId"
        WHERE l."tenantId" = ${c.tenantId} AND ${between('l."createdAt"', c)} ${c.userId ? Prisma.sql`AND l."userId" = ${c.userId}` : Prisma.empty} GROUP BY 1 ORDER BY total DESC`);
      const total = sum(rows, 'total');
      return {
        columns: [{ key: 'atendente', label: 'Atendente' }, { key: 'total', label: 'Recebidos', type: 'number' }, { key: 'parte', label: '% do total', type: 'percent' },
          { key: 'rodizio', label: 'Por rodízio', type: 'number' }, { key: 'menos_ocupado', label: 'Por menor carga', type: 'number' }],
        rows: rows.map((r) => ({ ...r, parte: pct(Number(r.total), total) })), chart: { type: 'bar', x: 'atendente', series: ['total'] },
        kpis: [{ label: 'Distribuídos', value: total }],
      };
    },
  },
  {
    key: 'regras-automacao', category: 'Automação e envios', title: 'Regras de automação',
    description: 'Quantas vezes cada regra de palavra-chave foi acionada.', filters: ['period'],
    async run(c) {
      const rows = await q(c, Prisma.sql`
        SELECT r.name AS regra, count(l.id) AS execucoes, max(l."createdAt") AS ultima
        FROM "AutomationRule" r LEFT JOIN "AutomationLog" l ON l."ruleId" = r.id AND ${between('l."createdAt"', c)}
        WHERE r."tenantId" = ${c.tenantId} GROUP BY r.id ORDER BY execucoes DESC`);
      return { columns: [{ key: 'regra', label: 'Regra' }, { key: 'execucoes', label: 'Acionamentos', type: 'number' }, { key: 'ultima', label: 'Último acionamento', type: 'datetime' }], rows, chart: { type: 'bar', x: 'regra', series: ['execucoes'] } };
    },
  },
  {
    key: 'campanhas', category: 'Automação e envios', title: 'Campanhas',
    description: 'Resultado dos disparos: enviados, falhas e o que ainda está na fila.', filters: ['period'],
    async run(c) {
      const rows = await q(c, Prisma.sql`
        SELECT cp.name AS campanha, cp.status AS situacao, cp."createdAt" AS criada, count(cc.id) AS total,
          count(cc.id) FILTER (WHERE cc.status = 'SENT') AS enviadas, count(cc.id) FILTER (WHERE cc.status = 'FAILED') AS falhas, count(cc.id) FILTER (WHERE cc.status = 'PENDING') AS na_fila
        FROM "Campaign" cp LEFT JOIN "CampaignContact" cc ON cc."campaignId" = cp.id
        WHERE cp."tenantId" = ${c.tenantId} AND ${between('cp."createdAt"', c)} GROUP BY cp.id ORDER BY cp."createdAt" DESC`);
      const st: Record<string, string> = { DRAFT: 'Rascunho', RUNNING: 'Enviando', PAUSED: 'Pausada', DONE: 'Concluída', CANCELED: 'Cancelada' };
      const out = rows.map((r) => ({ ...r, situacao: st[r.situacao as string] ?? r.situacao, sucesso: pct(Number(r.enviadas), Number(r.enviadas) + Number(r.falhas)) }));
      return {
        columns: [{ key: 'campanha', label: 'Campanha' }, { key: 'situacao', label: 'Situação' }, { key: 'criada', label: 'Criada em', type: 'datetime' }, { key: 'total', label: 'Contatos', type: 'number' },
          { key: 'enviadas', label: 'Enviadas', type: 'number' }, { key: 'falhas', label: 'Falhas', type: 'number' }, { key: 'na_fila', label: 'Na fila', type: 'number' }, { key: 'sucesso', label: 'Sucesso', type: 'percent' }],
        rows: out, kpis: [{ label: 'Mensagens enviadas', value: sum(out, 'enviadas') }, { label: 'Falhas', value: sum(out, 'falhas') }],
      };
    },
  },
  {
    key: 'mensagens-agendadas', category: 'Automação e envios', title: 'Mensagens agendadas',
    description: 'Mensagens agendadas para o período, por situação.', filters: ['period'],
    async run(c) {
      const rows = await q(c, Prisma.sql`SELECT status, count(*) AS total FROM "ScheduledMessage" WHERE "tenantId" = ${c.tenantId} AND ${between('"sendAt"', c)} GROUP BY 1`);
      const st: Record<string, string> = { PENDING: 'Programadas', SENT: 'Enviadas', FAILED: 'Com falha', CANCELED: 'Canceladas' };
      const out = Object.keys(st).map((k) => ({ situacao: st[k], total: Number(rows.find((r) => r.status === k)?.total ?? 0) }));
      return { columns: [{ key: 'situacao', label: 'Situação' }, { key: 'total', label: 'Mensagens', type: 'number' }], rows: out, chart: { type: 'bar', x: 'situacao', series: ['total'] } };
    },
  },
  {
    key: 'follow-ups', category: 'Automação e envios', title: 'Follow-ups automáticos',
    description: 'Lembretes enviados a clientes que pararam de responder, e quantos voltaram a falar.', filters: ['period', 'queue', 'user', 'connection'],
    async run(c) {
      const rows = fillDays(c, await q(c, Prisma.sql`
        SELECT ${dayOf('t."followUpSentAt"', c)} AS dia, count(*) AS enviados,
          count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "Message" m WHERE m."ticketId" = t.id AND NOT m."fromMe" AND m."createdAt" > t."followUpSentAt")) AS responderam
        FROM "Ticket" t WHERE ${ticketWhere(c)} AND ${between('t."followUpSentAt"', c)} GROUP BY 1`), ['enviados', 'responderam']);
      return {
        columns: [{ key: 'dia', label: 'Dia', type: 'date' }, { key: 'enviados', label: 'Enviados', type: 'number' }, { key: 'responderam', label: 'Cliente respondeu', type: 'number' }],
        rows, chart: { type: 'bar', x: 'dia', series: ['enviados', 'responderam'] },
        kpis: [{ label: 'Enviados', value: sum(rows, 'enviados') }, { label: 'Taxa de retorno', value: pct(sum(rows, 'responderam'), sum(rows, 'enviados')), type: 'percent' }],
      };
    },
  },
  // ===== Chegam com os próximos canais (Etapa 9) =====
  { key: 'custos-whatsapp', category: 'Canais e marketing', title: 'Custos do WhatsApp oficial', description: 'Conversas cobradas pela API oficial da Meta.', filters: ['period'], comingInStage: 9 },
  { key: 'meta-ads', category: 'Canais e marketing', title: 'Anúncios Meta (clique para WhatsApp)', description: 'Conversas vindas de anúncios do Facebook e Instagram.', filters: ['period'], comingInStage: 9 },
  { key: 'rastreamento', category: 'Canais e marketing', title: 'Links rastreáveis', description: 'Cliques e conversas gerados por cada link rastreável.', filters: ['period'], comingInStage: 9 },
  { key: 'webchat', category: 'Canais e marketing', title: 'Chat do site', description: 'Atendimentos iniciados pelo chat do site.', filters: ['period'], comingInStage: 9 },
  { key: 'chamadas', category: 'Canais e marketing', title: 'Ligações', description: 'Ligações recebidas e feitas, duração e atendente.', filters: ['period'], comingInStage: 9 },
];

export const reportCatalog = () =>
  reports.map(({ key, title, category, description, filters, comingInStage }) => ({ key, title, category, description, filters, available: !comingInStage, comingInStage: comingInStage ?? null }));

export const findReport = (key: string) => reports.find((r) => r.key === key);

/** Período em dias locais → instantes UTC. Padrão: últimos 30 dias. */
export function periodFrom(tz: string, fromDay?: string, toDay?: string) {
  const today = localDate(new Date(), tz);
  let to = toDay ?? today;
  let from = fromDay ?? addDays(to, -29);
  if (from > to) [from, to] = [to, from];
  if (addDays(from, 366) < to) from = addDays(to, -366);
  return { fromDay: from, toDay: to };
}
