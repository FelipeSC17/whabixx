import type { Connection, Contact } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { sendAndStore } from './outbound.js';
import { getTenantSettings } from './settings.js';
import { ticketInclude } from './tickets.js';
import { formatLocal } from './agenda.js';
import { runBilling } from './billing.js';
import { runEmailPolling, runTelegramPolling } from './channels.js';

/** Troca {{nome}} e {{primeiro_nome}} pelos dados do contato. */
export function personalize(text: string, contact: Pick<Contact, 'name'>) {
  const first = contact.name.trim().split(/\s+/)[0] ?? '';
  return text.replace(/\{\{\s*nome\s*\}\}/gi, contact.name).replace(/\{\{\s*primeiro_nome\s*\}\}/gi, first);
}

/**
 * Envia uma mensagem a um contato fora de uma conversa em andamento.
 * Usa a conversa aberta se houver; senão registra numa conversa encerrada
 * (se o cliente responder, abre um atendimento novo normalmente).
 */
export async function sendToContact(app: FastifyInstance, conn: Connection, contact: Contact, body: string, senderName: string, userId?: number | null) {
  const { prisma } = app;
  let ticket = await prisma.ticket.findFirst({ where: { contactId: contact.id, status: { in: ['PENDING', 'OPEN'] } }, orderBy: { id: 'desc' } });
  if (!ticket) {
    ticket = await prisma.ticket.create({
      data: { tenantId: contact.tenantId, contactId: contact.id, connectionId: conn.id, origin: 'ACTIVE', status: 'CLOSED', closedAt: new Date(), closeReason: 'Envio automático' },
    });
  }
  const message = await sendAndStore(app, conn, { ticketId: ticket.id, number: contact.number, body, senderName, userId: userId ?? null });
  const t = await prisma.ticket.update({
    where: { id: ticket.id },
    data: { lastMessage: body.length > 120 ? `${body.slice(0, 117)}...` : body, lastMessageAt: message.createdAt },
    include: ticketInclude,
  });
  app.realtime.toTenant(contact.tenantId, 'ticket:update', t);
  return message;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

async function runScheduledMessages(app: FastifyInstance, now: Date) {
  const { prisma } = app;
  const due = await prisma.scheduledMessage.findMany({
    where: { status: 'PENDING', sendAt: { lte: now } },
    orderBy: { sendAt: 'asc' },
    take: 50,
    include: { contact: true },
  });
  for (const m of due) {
    try {
      const conn = m.connectionId
        ? await prisma.connection.findFirst({ where: { id: m.connectionId, tenantId: m.tenantId } })
        : await prisma.connection.findFirst({ where: { tenantId: m.tenantId }, orderBy: [{ isDefault: 'desc' }, { id: 'asc' }] });
      if (!conn) throw new Error('Nenhuma conexão de WhatsApp disponível');
      await sendToContact(app, conn, m.contact, m.body, 'Agendamento', m.createdById);
      await prisma.scheduledMessage.update({ where: { id: m.id }, data: { status: 'SENT', sentAt: new Date() } });
    } catch (e) {
      await prisma.scheduledMessage.update({ where: { id: m.id }, data: { status: 'FAILED', error: errText(e) } });
    }
  }
}

async function runCampaigns(app: FastifyInstance, now: Date) {
  const { prisma } = app;
  const running = await prisma.campaign.findMany({ where: { status: 'RUNNING', nextSendAt: { lte: now } } });
  for (const c of running) {
    const next = await prisma.campaignContact.findFirst({ where: { campaignId: c.id, status: 'PENDING' }, orderBy: { id: 'asc' }, include: { contact: true } });
    if (!next) {
      await prisma.campaign.update({ where: { id: c.id }, data: { status: 'DONE', nextSendAt: null } });
      app.realtime.toTenant(c.tenantId, 'campaign:update', { id: c.id });
      continue;
    }
    try {
      const conn = await prisma.connection.findFirst({ where: { id: c.connectionId, tenantId: c.tenantId } });
      if (!conn) throw new Error('A conexão da campanha não existe mais');
      await sendToContact(app, conn, next.contact, personalize(c.message, next.contact), 'Campanha', c.createdById);
      await prisma.campaignContact.update({ where: { id: next.id }, data: { status: 'SENT', sentAt: new Date() } });
    } catch (e) {
      await prisma.campaignContact.update({ where: { id: next.id }, data: { status: 'FAILED', error: errText(e) } });
    }
    const delay = c.delayMinSec + Math.random() * Math.max(0, c.delayMaxSec - c.delayMinSec);
    await prisma.campaign.update({ where: { id: c.id }, data: { nextSendAt: new Date(now.getTime() + delay * 1000) } });
    app.realtime.toTenant(c.tenantId, 'campaign:update', { id: c.id });
  }
}

async function runFollowUps(app: FastifyInstance, now: Date) {
  const { prisma } = app;
  const tenants = await prisma.tenantSetting.findMany({ where: { key: 'followUp' } });
  for (const row of tenants) {
    const { followUp } = await getTenantSettings(prisma, row.tenantId);
    if (!followUp.enabled) continue;
    const limit = new Date(now.getTime() - followUp.afterMinutes * 60_000);
    const candidates = await prisma.ticket.findMany({
      where: {
        tenantId: row.tenantId,
        status: { in: ['OPEN', 'PENDING'] },
        followUpSentAt: null,
        botFlowId: null,
        connectionId: { not: null },
        lastMessageAt: { lte: limit },
      },
      take: 100,
      include: { contact: true, connection: true },
    });
    for (const t of candidates) {
      const last = await prisma.message.findFirst({ where: { ticketId: t.id }, orderBy: { id: 'desc' } });
      // Só quando quem falou por último foi a empresa (o cliente ficou sem responder).
      if (!last?.fromMe || !t.connection || t.connection.status !== 'CONNECTED') continue;
      try {
        await sendAndStore(app, t.connection, { ticketId: t.id, number: t.contact.number, body: followUp.message, senderName: 'Follow-up' });
        const u = await prisma.ticket.update({ where: { id: t.id }, data: { followUpSentAt: now, lastMessage: followUp.message, lastMessageAt: now }, include: ticketInclude });
        app.realtime.toTenant(t.tenantId, 'ticket:update', u);
      } catch (e) {
        app.log.warn({ err: e, ticketId: t.id }, 'falha ao enviar follow-up');
        await prisma.ticket.update({ where: { id: t.id }, data: { followUpSentAt: now } });
      }
    }
  }
}

/** Lembrete de agendamento pelo WhatsApp, X horas antes. */
async function runAppointmentReminders(app: FastifyInstance, now: Date) {
  const { prisma } = app;
  const soon = await prisma.appointment.findMany({
    where: {
      status: { in: ['SCHEDULED', 'CONFIRMED'] },
      reminderHours: { gt: 0 },
      reminderSentAt: null,
      contactId: { not: null },
      startAt: { gt: now, lte: new Date(now.getTime() + 168 * 3_600_000) },
    },
    take: 100,
    include: { contact: true, bookingPage: { select: { timezone: true } } },
  });
  for (const a of soon) {
    if (a.startAt.getTime() - a.reminderHours * 3_600_000 > now.getTime() || !a.contact) continue;
    // Marca antes de enviar: nunca manda o mesmo lembrete duas vezes.
    await prisma.appointment.update({ where: { id: a.id }, data: { reminderSentAt: now } });
    const conn = await prisma.connection.findFirst({ where: { tenantId: a.tenantId, status: 'CONNECTED' }, orderBy: [{ isDefault: 'desc' }, { id: 'asc' }] });
    if (!conn) continue;
    const tz = a.bookingPage?.timezone ?? (await getTenantSettings(prisma, a.tenantId)).businessHours.timezone;
    const text = personalize(`Olá {{primeiro_nome}}! Lembrete: "${a.title}" em ${formatLocal(a.startAt, tz)}. Se não puder comparecer, é só responder esta mensagem.`, a.contact);
    await sendToContact(app, conn, a.contact, text, 'Agenda').catch((e) => app.log.warn({ err: e, appointmentId: a.id }, 'falha no lembrete'));
  }
}

/** Roda tudo que está programado até `now`. Chamado periodicamente pelo servidor. */
export async function runScheduler(app: FastifyInstance, now = new Date()) {
  await runScheduledMessages(app, now);
  await runCampaigns(app, now);
  await runFollowUps(app, now);
  await runAppointmentReminders(app, now);
  await runBilling(app, now);
  await runTelegramPolling(app);
  await runEmailPolling(app);
}

let lastRun: Date | null = null;
let lastError: string | null = null;
let interval = 15_000;
/** Situação do agendador: ok se rodou há pouco tempo. */
export function schedulerHealth() {
  const ago = lastRun ? Date.now() - lastRun.getTime() : null;
  return { lastRun, lastError, ok: ago !== null && ago < interval * 4 };
}

/** Liga o agendador em intervalo fixo, sem sobreposição de rodadas. */
export function startScheduler(app: FastifyInstance, everyMs = 15_000) {
  interval = everyMs;
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await runScheduler(app);
      lastRun = new Date();
      lastError = null;
    } catch (e) {
      lastRun = new Date();
      lastError = e instanceof Error ? e.message.slice(0, 300) : String(e);
      app.log.error({ err: e }, 'falha no agendador');
    } finally {
      busy = false;
    }
  }, everyMs);
  app.addHook('onClose', async () => clearInterval(timer));
}
