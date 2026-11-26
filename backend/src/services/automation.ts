import type { Connection, Prisma, Ticket } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import {
  formatMenu,
  HANDOFF_TEXT,
  INVALID_TEXT,
  matchOption,
  MAX_INVALID,
  type BotNode,
} from './bot.js';
import { sendAndStore } from './outbound.js';
import { getTenantSettings, saveTenantSettings, type BusinessHours, type Weekday } from './settings.js';
import { ticketInclude } from './tickets.js';
import { runRules } from './rules.js';

const DAYS: Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** A data/hora está dentro do horário de atendimento (no fuso da empresa)? */
export function isWithinBusinessHours(bh: BusinessHours, now = new Date()) {
  if (!bh.enabled) return true;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: bh.timezone || 'America/Sao_Paulo',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const day = DAYS[['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'))];
  const hhmm = `${get('hour')}:${get('minute')}`;
  return (bh.week[day] ?? []).some(([start, end]) => hhmm >= start && hhmm <= end);
}

type Ctx = { app: FastifyInstance; conn: Connection; number: string };

async function setTicket(app: FastifyInstance, id: number, data: Prisma.TicketUncheckedUpdateInput) {
  const t = await app.prisma.ticket.update({ where: { id }, data, include: ticketInclude });
  app.realtime.toTenant(t.tenantId, 'ticket:update', t);
  return t;
}

const say = (ctx: Ctx, ticketId: number, body: string) =>
  sendAndStore(ctx.app, ctx.conn, { ticketId, number: ctx.number, body, senderName: 'Bot' });

const stopBot = { botFlowId: null, botNodeId: null, botRetries: 0 } as const;

/** Executa uma etapa do fluxo (e as seguintes, quando encadeadas). */
async function runNode(ctx: Ctx, ticket: Ticket, nodes: BotNode[], nodeId: string, depth = 0): Promise<void> {
  const node = nodes.find((n) => n.id === nodeId);
  if (!node || depth > 25) {
    // Fluxo quebrado ou em laço: entrega para humano em vez de travar.
    await setTicket(ctx.app, ticket.id, stopBot);
    await autoAssign(ctx.app, ticket.id);
    return;
  }
  switch (node.type) {
    case 'message':
      await say(ctx, ticket.id, node.text);
      if (node.next) return runNode(ctx, ticket, nodes, node.next, depth + 1);
      await setTicket(ctx.app, ticket.id, stopBot);
      await autoAssign(ctx.app, ticket.id);
      return;
    case 'menu':
      await say(ctx, ticket.id, formatMenu(node));
      await setTicket(ctx.app, ticket.id, { botNodeId: node.id, botRetries: 0 });
      return;
    case 'transfer': {
      if (node.text) await say(ctx, ticket.id, node.text);
      await setTicket(ctx.app, ticket.id, {
        ...stopBot,
        ...(node.queueId !== undefined && node.queueId !== null ? { queueId: node.queueId } : {}),
        ...(node.userId ? { userId: node.userId, status: 'OPEN' } : {}),
      });
      if (!node.userId) await autoAssign(ctx.app, ticket.id);
      return;
    }
    case 'close':
      if (node.text) await say(ctx, ticket.id, node.text);
      await setTicket(ctx.app, ticket.id, { ...stopBot, status: 'CLOSED', closedAt: new Date(), closeReason: 'Encerrado pelo chatbot' });
      return;
  }
}

/**
 * Automação para mensagens de clientes: horário de atendimento, chatbot e distribuição.
 * Nunca lança erro (o webhook do motor não pode falhar por causa disso).
 */
export async function onCustomerMessage(app: FastifyInstance, conn: Connection, ticketId: number, text: string, isNewTicket: boolean) {
  try {
    // 1) Regras por palavra-chave (também valem para conversas com atendente, só etiquetando).
    const ruled = await runRules(app, conn, ticketId, text, isNewTicket);
    if (ruled.closed) return;
    const ticket = await app.prisma.ticket.findUnique({ where: { id: ticketId }, include: { contact: true } });
    if (!ticket || ticket.status !== 'PENDING') return;
    // Uma regra já cuidou da mensagem (respondeu ou direcionou): sem bot/aviso de horário para ela.
    if (ruled.routed || ruled.replied) {
      if (ticket.botFlowId && ruled.routed) await setTicket(app, ticket.id, stopBot);
      if (!ticket.botFlowId || ruled.routed) await autoAssign(app, ticket.id);
      return;
    }
    const ctx: Ctx = { app, conn, number: ticket.contact.number };
    const settings = await getTenantSettings(app.prisma, ticket.tenantId);

    if (isNewTicket) {
      if (!isWithinBusinessHours(settings.businessHours)) {
        if (!ticket.outOfHoursNotifiedAt) {
          await say(ctx, ticket.id, settings.businessHours.message);
          await setTicket(app, ticket.id, { outOfHoursNotifiedAt: new Date() });
        }
        return;
      }
      const flow = conn.chatFlowId
        ? await app.prisma.chatFlow.findFirst({ where: { id: conn.chatFlowId, tenantId: ticket.tenantId, isActive: true } })
        : null;
      if (flow) {
        await setTicket(app, ticket.id, { botFlowId: flow.id, botRetries: 0 });
        await runNode(ctx, ticket, flow.nodes as BotNode[], flow.startNodeId);
        return;
      }
      await autoAssign(app, ticket.id);
      return;
    }

    if (!ticket.botFlowId || !ticket.botNodeId) return;
    const flow = await app.prisma.chatFlow.findUnique({ where: { id: ticket.botFlowId } });
    const nodes = (flow?.nodes ?? []) as BotNode[];
    const node = nodes.find((n) => n.id === ticket.botNodeId);
    if (!flow || !node || node.type !== 'menu') {
      await setTicket(app, ticket.id, stopBot);
      await autoAssign(app, ticket.id);
      return;
    }
    const option = matchOption(node, text);
    if (option) return runNode(ctx, ticket, nodes, option.next);
    if (ticket.botRetries + 1 >= MAX_INVALID) {
      await say(ctx, ticket.id, HANDOFF_TEXT);
      await setTicket(app, ticket.id, stopBot);
      await autoAssign(app, ticket.id);
      return;
    }
    await say(ctx, ticket.id, `${INVALID_TEXT}\n\n${node.options.map((o) => `${o.key} - ${o.label}`).join('\n')}`);
    await setTicket(app, ticket.id, { botRetries: ticket.botRetries + 1 });
  } catch (e) {
    app.log.warn({ err: e, ticketId }, 'falha na automação de entrada; conversa segue para atendimento humano');
    // Nunca deixa a conversa presa no bot: tira o bot e tenta distribuir.
    try {
      const t = await app.prisma.ticket.findUnique({ where: { id: ticketId } });
      if (t?.botFlowId) await setTicket(app, ticketId, stopBot);
      await autoAssign(app, ticketId);
    } catch (e2) {
      app.log.error({ err: e2, ticketId }, 'falha ao liberar conversa do bot');
    }
  }
}

/** Entrega uma conversa aguardando a um atendente online, conforme a regra da empresa. */
export async function autoAssign(app: FastifyInstance, ticketId: number) {
  const { prisma } = app;
  const ticket = await prisma.ticket.findUnique({ where: { id: ticketId } });
  if (!ticket || ticket.status !== 'PENDING' || ticket.userId || ticket.botFlowId) return;
  const settings = await getTenantSettings(prisma, ticket.tenantId);
  if (settings.autoAssign === 'off') return;

  const online = new Set(app.realtime.onlineUsers(ticket.tenantId));
  const pool = ticket.queueId
    ? (await prisma.queue.findUnique({ where: { id: ticket.queueId }, select: { users: { select: { id: true, isActive: true } } } }))?.users ?? []
    : await prisma.user.findMany({ where: { tenantId: ticket.tenantId, role: { not: 'SUPER' } }, select: { id: true, isActive: true } });
  const candidates = pool.filter((u) => u.isActive && online.has(u.id)).map((u) => u.id).sort((a, b) => a - b);
  if (!candidates.length) return;

  let chosen: number;
  if (settings.autoAssign === 'round_robin') {
    chosen = candidates.find((id) => id > settings.lastAssignedUserId) ?? candidates[0];
  } else {
    const load = await prisma.ticket.groupBy({ by: ['userId'], where: { userId: { in: candidates }, status: 'OPEN' }, _count: true });
    const count = (id: number) => load.find((l) => l.userId === id)?._count ?? 0;
    chosen = candidates.reduce((best, id) => (count(id) < count(best) ? id : best), candidates[0]);
  }
  // Só atribui se ninguém pegou nesse meio-tempo.
  const { count } = await prisma.ticket.updateMany({ where: { id: ticket.id, status: 'PENDING', userId: null }, data: { userId: chosen, status: 'OPEN' } });
  if (!count) return;
  await saveTenantSettings(prisma, ticket.tenantId, { lastAssignedUserId: chosen });
  await prisma.assignmentLog.create({ data: { tenantId: ticket.tenantId, ticketId: ticket.id, userId: chosen, mode: settings.autoAssign } });
  const updated = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id }, include: ticketInclude });
  app.realtime.toTenant(ticket.tenantId, 'ticket:update', updated);
}
