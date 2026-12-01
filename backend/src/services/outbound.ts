import type { Connection } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import type { ProviderName } from '../providers/types.js';

/** Envia texto por uma conexão e grava a mensagem no ticket (histórico + tempo real). */
export async function sendAndStore(
  app: FastifyInstance,
  conn: Connection,
  opts: { ticketId: number; number: string; body: string; userId?: number | null; senderName?: string | null },
) {
  const provider = await app.providers.get(conn.provider as ProviderName);
  const sent = await provider.sendText(
    { key: conn.instanceKey, secret: conn.instanceToken ? app.cipher.decrypt(conn.instanceToken) : null, settings: (conn.settings ?? {}) as Record<string, unknown> },
    opts.number,
    opts.body,
    conn.provider === 'EMAIL' ? await emailThread(app, opts.ticketId) : undefined,
  );
  // Se o motor repetir um ID já usado neste ticket, grava sem ID em vez de perder a mensagem.
  const taken = sent.id ? await app.prisma.message.findFirst({ where: { ticketId: opts.ticketId, externalId: sent.id } }) : null;
  const message = await app.prisma.message.create({
    data: {
      tenantId: conn.tenantId,
      ticketId: opts.ticketId,
      externalId: taken ? null : sent.id ?? null,
      fromMe: true,
      body: opts.body,
      userId: opts.userId ?? null,
      senderName: opts.senderName ?? null,
    },
  });
  // Resposta de um atendente: marca a primeira resposta humana do atendimento.
  if (opts.userId) {
    await app.prisma.ticket.updateMany({ where: { id: opts.ticketId, firstResponseAt: null }, data: { firstResponseAt: message.createdAt } });
  }
  app.realtime.toTenant(conn.tenantId, 'message:new', { ticketId: opts.ticketId, message });
  return message;
}

/** Assunto e e-mail a que se está respondendo (canal de e-mail). */
async function emailThread(app: FastifyInstance, ticketId: number) {
  const t = await app.prisma.ticket.findUnique({ where: { id: ticketId }, select: { subject: true } });
  const last = await app.prisma.message.findFirst({ where: { ticketId, fromMe: false, externalId: { not: null } }, orderBy: { id: 'desc' }, select: { externalId: true } });
  return { subject: t?.subject ?? null, inReplyTo: last?.externalId ?? null };
}

export type SendAndStore = (conn: Connection, opts: Parameters<typeof sendAndStore>[2]) => ReturnType<typeof sendAndStore>;
