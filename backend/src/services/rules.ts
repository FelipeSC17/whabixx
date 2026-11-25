import type { AutomationRule, Connection } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { normalize } from './bot.js';
import { sendAndStore } from './outbound.js';
import { ticketInclude } from './tickets.js';

export const ruleActionsSchema = z
  .object({
    tagIds: z.array(z.number().int().positive()).max(20).optional(),
    queueId: z.number().int().positive().nullable().optional(),
    reply: z.string().trim().min(1).max(4096).optional(),
    close: z.boolean().optional(),
  })
  .refine((a) => (a.tagIds?.length ?? 0) > 0 || !!a.queueId || !!a.reply || !!a.close, 'Escolha pelo menos uma ação');
export type RuleActions = z.infer<typeof ruleActionsSchema>;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A palavra/frase aparece inteira no texto (sem acento/maiúscula; "pix" não casa com "pixel"). */
export function containsKeyword(text: string, keyword: string) {
  const k = normalize(keyword);
  if (!k) return false;
  return new RegExp(`(^|[^a-z0-9])${escape(k).replace(/\s+/g, '\\s+')}($|[^a-z0-9])`).test(normalize(text));
}

export function ruleMatches(rule: Pick<AutomationRule, 'keywords' | 'matchMode'>, text: string) {
  const kws = (rule.keywords as string[]) ?? [];
  if (!kws.length) return false;
  return rule.matchMode === 'all' ? kws.every((k) => containsKeyword(text, k)) : kws.some((k) => containsKeyword(text, k));
}

/**
 * Aplica as regras ativas a uma mensagem do cliente.
 * Em conversa já com atendente (OPEN), só etiquetas são aplicadas — não mexe na fila nem responde.
 */
export async function runRules(
  app: FastifyInstance,
  conn: Connection,
  ticketId: number,
  text: string,
  isNewTicket: boolean,
): Promise<{ fired: boolean; closed: boolean; routed: boolean; replied: boolean }> {
  const { prisma } = app;
  const out = { fired: false, closed: false, routed: false, replied: false };
  const ticket = await prisma.ticket.findUnique({ where: { id: ticketId }, include: { contact: true } });
  if (!ticket || ticket.status === 'CLOSED') return out;
  const rules = await prisma.automationRule.findMany({
    where: { tenantId: ticket.tenantId, isActive: true },
    orderBy: [{ priority: 'desc' }, { id: 'asc' }],
  });
  const human = ticket.status === 'OPEN';

  for (const rule of rules) {
    if (rule.onlyNewTicket && !isNewTicket) continue;
    if (!ruleMatches(rule, text)) continue;
    const a = rule.actions as RuleActions;
    const done: string[] = [];

    if (a.tagIds?.length) {
      const tags = await prisma.tag.findMany({ where: { id: { in: a.tagIds }, tenantId: ticket.tenantId } });
      if (tags.length) {
        const c = await prisma.contact.update({
          where: { id: ticket.contactId },
          data: { tags: { connect: tags.map((t) => ({ id: t.id })) } },
          include: { tags: true },
        });
        app.realtime.toTenant(ticket.tenantId, 'contact:update', c);
        done.push(`etiquetou: ${tags.map((t) => t.name).join(', ')}`);
      }
    }
    if (!human) {
      if (a.reply) {
        await sendAndStore(app, conn, { ticketId, number: ticket.contact.number, body: a.reply, senderName: 'Automação' });
        out.replied = true;
        done.push('respondeu automaticamente');
      }
      if (a.close) {
        const t = await prisma.ticket.update({
          where: { id: ticketId },
          data: { status: 'CLOSED', closedAt: new Date(), closeReason: `Regra: ${rule.name}`, botFlowId: null, botNodeId: null },
          include: ticketInclude,
        });
        app.realtime.toTenant(ticket.tenantId, 'ticket:update', t);
        out.closed = true;
        done.push('encerrou');
      } else if (a.queueId) {
        const q = await prisma.queue.findFirst({ where: { id: a.queueId, tenantId: ticket.tenantId } });
        if (q) {
          const t = await prisma.ticket.update({
            where: { id: ticketId },
            data: { queueId: q.id, botFlowId: null, botNodeId: null },
            include: ticketInclude,
          });
          app.realtime.toTenant(ticket.tenantId, 'ticket:update', t);
          out.routed = true;
          done.push(`mandou para a fila ${q.name}`);
        }
      }
    }
    if (done.length) {
      out.fired = true;
      await prisma.automationLog.create({ data: { tenantId: ticket.tenantId, ruleId: rule.id, ticketId, summary: done.join('; ') } });
    }
    if (out.closed || (done.length && rule.stopProcessing)) break;
  }
  return out;
}
