import type { Connection, PrismaClient, Prisma } from '@prisma/client';
import type { ProviderEvent } from '../providers/types.js';
import { phoneFromJid } from '../providers/types.js';
import type { Realtime } from '../realtime.js';

/** Inclusões padrão de um ticket devolvido pela API. */
export const ticketInclude = {
  contact: true,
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
export async function ingestMessage(prisma: PrismaClient, realtime: Realtime, conn: Connection, ev: MessageEvent) {
  if (IGNORED.test(ev.chat)) return null;
  const number = phoneFromJid(ev.chat);
  if (!number || !/^\d{6,20}$/.test(number)) return null;
  const body = ev.text?.trim() || '[mídia ou tipo de mensagem ainda não suportado]';

  let contact = await prisma.contact.findUnique({ where: { tenantId_number: { tenantId: conn.tenantId, number } } });
  if (!contact) {
    contact = await prisma.contact.create({
      data: { tenantId: conn.tenantId, number, name: (!ev.fromMe && ev.senderName) || number },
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
  if (!ticket) {
    ticket = await prisma.ticket.create({ data: { tenantId: conn.tenantId, contactId: contact.id, connectionId: conn.id } });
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
  const updated = await prisma.ticket.update({
    where: { id: ticket.id },
    data: {
      lastMessage: preview(body),
      lastMessageAt: message.createdAt,
      connectionId: ticket.connectionId ?? conn.id,
      ...(ev.fromMe ? {} : { unreadCount: { increment: 1 } }),
    },
    include: ticketInclude,
  });

  realtime.toTenant(conn.tenantId, 'message:new', { ticketId: ticket.id, message });
  realtime.toTenant(conn.tenantId, 'ticket:update', updated);
  return message;
}
