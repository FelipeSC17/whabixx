import type { Connection, PrismaClient, Prisma } from '@prisma/client';
import type { ProviderEvent } from '../providers/types.js';
import { phoneFromJid } from '../providers/types.js';
import type { Realtime } from '../realtime.js';
import type { SendAndStore } from './outbound.js';
import { getTenantSettings } from './settings.js';

/** Inclusões padrão de um ticket devolvido pela API. */
export const ticketInclude = {
  contact: { include: { tags: true } },
  user: { select: { id: true, name: true } },
  queue: { select: { id: true, name: true, color: true } },
  connection: { select: { id: true, name: true, provider: true } },
} satisfies Prisma.TicketInclude;

type MessageEvent = Extract<ProviderEvent, { type: 'message' }>;

/** Conversas que não viram atendimento: grupos, status, canais. */
const IGNORED = /@(g\.us|broadcast|newsletter)$/;

const preview = (text: string) => (text.length > 120 ? `${text.slice(0, 117)}...` : text);

/**
 * Registra uma mensagem que chegou pelo motor: cria/atualiza contato e ticket,
 * evita duplicar e avisa a empresa em tempo real.
 */
export async function ingestMessage(
  deps: {
    prisma: PrismaClient;
    realtime: Realtime;
    send?: SendAndStore;
    /** Chamado depois de gravar uma mensagem do cliente (horário, chatbot, distribuição). */
    afterCustomerMessage?: (ticketId: number, text: string, isNewTicket: boolean) => Promise<void>;
  },
  conn: Connection,
  ev: MessageEvent,
) {
  const { prisma, realtime } = deps;
  if (IGNORED.test(ev.chat)) return null;
  const number = /^(tg|web|ig|fb|em):/.test(ev.chat) ? ev.chat : phoneFromJid(ev.chat);
  if (!number || !(/^\d{6,20}$/.test(number) || /^(tg|web|ig|fb):[A-Za-z0-9_-]{1,80}$/.test(number) || /^em:[^\s@]{1,100}@[^\s@]{1,150}$/.test(number))) return null;
  const body = ev.text?.trim() || '[mídia ou tipo de mensagem ainda não suportado]';

  let contact = await prisma.contact.findUnique({ where: { tenantId_number: { tenantId: conn.tenantId, number } } });
  if (!contact) {
    contact = await prisma.contact.create({
      data: { tenantId: conn.tenantId, number, name: (!ev.fromMe && ev.senderName) || (number.startsWith('em:') ? number.slice(3) : number), email: number.startsWith('em:') ? number.slice(3) : null },
    });
  } else if (!ev.fromMe && ev.senderName && contact.name === contact.number) {
    contact = await prisma.contact.update({ where: { id: contact.id }, data: { name: ev.senderName } });
  }

  // Mesmo aviso reenviado pelo motor, ou eco de uma mensagem enviada pelo próprio Whabixx.
  const dup = await prisma.message.findFirst({ where: { externalId: ev.id, ticket: { contactId: contact.id } } });
  if (dup) return null;

  let ticket = await prisma.ticket.findFirst({
    where: { contactId: contact.id, status: { in: ['PENDING', 'OPEN'] } },
    orderBy: { id: 'desc' },
  });

  // Resposta de nota (1 a 5) a um pedido de avaliação recente: registra e não abre atendimento.
  if (!ticket && !ev.fromMe && /^\s*[1-5]\s*$/.test(body)) {
    const rated = await captureRating(deps, conn, contact.id, contact.number, ev, Number(body.trim()));
    if (rated) return rated;
  }

  const isNewTicket = !ticket;
  if (!ticket) {
    ticket = await prisma.ticket.create({ data: { tenantId: conn.tenantId, contactId: contact.id, connectionId: conn.id, origin: ev.fromMe ? 'ACTIVE' : 'RECEPTIVE', subject: ev.subject?.slice(0, 250) ?? null } });
  } else if (ev.subject && !ticket.subject) {
    ticket = await prisma.ticket.update({ where: { id: ticket.id }, data: { subject: ev.subject.slice(0, 250) } });
  }

  const message = await prisma.message.create({
    data: {
      tenantId: conn.tenantId,
      ticketId: ticket.id,
      externalId: ev.id,
      fromMe: ev.fromMe,
      body,
      senderName: ev.fromMe ? null : ev.senderName ?? null,
      createdAt: new Date(ev.timestamp || Date.now()),
    },
  });
  // Respondido pelo celular da empresa: conta como primeira resposta humana.
  if (ev.fromMe) await prisma.ticket.updateMany({ where: { id: ticket.id, firstResponseAt: null }, data: { firstResponseAt: message.createdAt } });
  const updated = await prisma.ticket.update({
    where: { id: ticket.id },
    data: {
      lastMessage: preview(body),
      lastMessageAt: message.createdAt,
      connectionId: ticket.connectionId ?? conn.id,
      // Mensagem enviada pelo celular (não pelo Whabixx): um humano assumiu, o bot para.
      ...(ev.fromMe ? { botFlowId: null, botNodeId: null } : { unreadCount: { increment: 1 } }),
    },
    include: ticketInclude,
  });

  realtime.toTenant(conn.tenantId, 'message:new', { ticketId: ticket.id, message });
  realtime.toTenant(conn.tenantId, 'ticket:update', updated);
  if (!ev.fromMe && deps.afterCustomerMessage) await deps.afterCustomerMessage(ticket.id, body, isNewTicket);
  return message;
}


const RATING_WINDOW_MS = 24 * 60 * 60 * 1000;

async function captureRating(
  deps: { prisma: PrismaClient; realtime: Realtime; send?: SendAndStore },
  conn: Connection,
  contactId: number,
  number: string,
  ev: MessageEvent,
  score: number,
) {
  const { prisma, realtime } = deps;
  const ticket = await prisma.ticket.findFirst({
    where: {
      contactId,
      status: 'CLOSED',
      rating: null,
      ratingRequestedAt: { gte: new Date(Date.now() - RATING_WINDOW_MS) },
    },
    orderBy: { ratingRequestedAt: 'desc' },
  });
  if (!ticket) return null;
  await prisma.rating.create({ data: { tenantId: ticket.tenantId, ticketId: ticket.id, userId: ticket.userId, score } });
  const message = await prisma.message.create({
    data: { tenantId: ticket.tenantId, ticketId: ticket.id, externalId: ev.id, fromMe: false, body: String(score), senderName: ev.senderName ?? null },
  });
  realtime.toTenant(ticket.tenantId, 'message:new', { ticketId: ticket.id, message });
  realtime.toTenant(ticket.tenantId, 'rating:new', { ticketId: ticket.id, score });
  if (deps.send) {
    const settings = await getTenantSettings(prisma, ticket.tenantId);
    await deps.send(conn, { ticketId: ticket.id, number, body: settings.ratingThanks, senderName: 'Sistema' }).catch(() => null);
  }
  return message;
}
