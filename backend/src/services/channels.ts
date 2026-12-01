import type { Connection, ConnectionStatus, Prisma } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import type { LinkStatus, ProviderEvent } from '../providers/types.js';
import { TelegramProvider } from '../providers/telegram.js';
import { EmailProvider } from '../providers/email.js';
import { ingestMessage } from './tickets.js';
import { sendAndStore } from './outbound.js';
import { onCustomerMessage } from './automation.js';

export const fromLink = (s: LinkStatus, hasQr: boolean): ConnectionStatus =>
  s === 'CONNECTED' ? 'CONNECTED' : hasQr ? 'QRCODE' : s === 'CONNECTING' ? 'CONNECTING' : 'DISCONNECTED';

/** Aparência e textos padrão do chat do site. */
export const webchatDefaults = {
  title: 'Fale com a gente',
  subtitle: 'Respondemos por aqui mesmo',
  welcome: 'Olá! 👋 Como podemos ajudar?',
  color: '#6d4df2',
  position: 'right',
  askName: true,
  askPhone: false,
};

/** Processa os avisos de um canal (QR, status, mensagens) — igual para webhook e para busca ativa. */
export async function handleProviderEvents(app: FastifyInstance, c: Connection, events: ProviderEvent[]) {
  const { prisma } = app;
  for (const ev of events) {
    if (ev.type === 'qr') {
      await prisma.connection.update({ where: { id: c.id }, data: { status: 'QRCODE', qrCode: ev.qr } });
    } else if (ev.type === 'status') {
      await prisma.connection.update({
        where: { id: c.id },
        data: { status: fromLink(ev.status, false), ...(ev.status !== 'CONNECTING' ? { qrCode: null } : {}), ...(ev.phone ? { phone: ev.phone } : {}) },
      });
    } else if (ev.type === 'message') {
      await ingestMessage(
        {
          prisma,
          realtime: app.realtime,
          send: (conn, opts) => sendAndStore(app, conn, opts),
          afterCustomerMessage: (ticketId, text, isNew) => onCustomerMessage(app, c, ticketId, text, isNew),
        },
        c,
        ev,
      );
    }
  }
}

/** Caixas de e-mail conectadas: busca os e-mails novos (IMAP). */
export async function runEmailPolling(app: FastifyInstance) {
  const { prisma, cipher } = app;
  const conns = await prisma.connection.findMany({ where: { provider: 'EMAIL', status: 'CONNECTED' } });
  for (const c of conns) {
    const settings = (c.settings ?? {}) as Record<string, unknown>;
    try {
      const p = (await app.providers.get('EMAIL')) as EmailProvider;
      const { events, cursor } = await p.poll({ key: c.instanceKey, secret: c.instanceToken ? cipher.decrypt(c.instanceToken) : null, settings });
      if (cursor !== settings.cursor) await prisma.connection.update({ where: { id: c.id }, data: { settings: { ...settings, cursor } as Prisma.InputJsonValue } });
      if (events.length) await handleProviderEvents(app, c, events);
    } catch (e) {
      app.log.warn({ err: e, connectionId: c.id }, 'falha ao buscar e-mails');
    }
  }
}

/** Telegram sem HTTPS (ex.: no computador): busca as mensagens novas de tempos em tempos. */
export async function runTelegramPolling(app: FastifyInstance) {
  const { prisma, cipher } = app;
  const conns = await prisma.connection.findMany({ where: { provider: 'TELEGRAM', status: 'CONNECTED' } });
  for (const c of conns) {
    const settings = (c.settings ?? {}) as { mode?: string; cursor?: number };
    if (settings.mode !== 'polling') continue;
    try {
      const tg = (await app.providers.get('TELEGRAM')) as TelegramProvider;
      const { events, cursor } = await tg.poll({ key: c.instanceKey, secret: c.instanceToken ? cipher.decrypt(c.instanceToken) : null, settings }, Number(settings.cursor) || 0);
      if (cursor !== settings.cursor) {
        await prisma.connection.update({ where: { id: c.id }, data: { settings: { ...settings, cursor } as Prisma.InputJsonValue } });
      }
      if (events.length) await handleProviderEvents(app, c, events);
    } catch (e) {
      app.log.warn({ err: e, connectionId: c.id }, 'falha ao buscar mensagens do Telegram');
    }
  }
}
