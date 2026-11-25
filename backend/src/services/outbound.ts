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
    { key: conn.instanceKey, secret: conn.instanceToken ? app.cipher.decrypt(conn.instanceToken) : null },
    opts.number,
    opts.body,
  );
  const message = await app.prisma.message.create({
    data: {
      tenantId: conn.tenantId,
      ticketId: opts.ticketId,
      externalId: sent.id ?? null,
      fromMe: true,
      body: opts.body,
      userId: opts.userId ?? null,
      senderName: opts.senderName ?? null,
    },
  });
  app.realtime.toTenant(conn.tenantId, 'message:new', { ticketId: opts.ticketId, message });
  return message;
}

export type SendAndStore = (conn: Connection, opts: Parameters<typeof sendAndStore>[2]) => ReturnType<typeof sendAndStore>;
