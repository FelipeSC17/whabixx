import type { FastifyInstance, FastifyRequest } from 'fastify';

/** Rotas que geram registro: primeiro trecho da URL → tipo do registro e onde buscar o nome. */
const ENTITIES: Record<string, { label: string; model?: string; field?: string }> = {
  appointments: { label: 'Agendamento', model: 'appointment', field: 'title' },
  'automation-rules': { label: 'Regra de automação', model: 'automationRule', field: 'name' },
  'booking-pages': { label: 'Link de agendamento', model: 'bookingPage', field: 'title' },
  campaigns: { label: 'Campanha', model: 'campaign', field: 'name' },
  'chat-flows': { label: 'Chatbot', model: 'chatFlow', field: 'name' },
  'closing-reasons': { label: 'Motivo de encerramento', model: 'closingReason', field: 'name' },
  contacts: { label: 'Contato', model: 'contact', field: 'name' },
  deals: { label: 'Oportunidade', model: 'deal', field: 'title' },
  knowledge: { label: 'Artigo da base de conhecimento', model: 'knowledgeArticle', field: 'title' },
  pipelines: { label: 'Funil de vendas', model: 'pipeline', field: 'name' },
  queues: { label: 'Fila', model: 'queue', field: 'name' },
  'quick-replies': { label: 'Resposta rápida', model: 'quickReply', field: 'shortcut' },
  tags: { label: 'Etiqueta', model: 'tag', field: 'name' },
  tasks: { label: 'Tarefa', model: 'task', field: 'title' },
  teams: { label: 'Equipe', model: 'team', field: 'name' },
  users: { label: 'Usuário', model: 'user', field: 'name' },
  'pix-keys': { label: 'Chave Pix', model: 'pixKey', field: 'label' },
  farewells: { label: 'Mensagem de despedida', model: 'farewellMessage', field: 'title' },
  'tracking-links': { label: 'Link rastreável', model: 'trackingLink', field: 'name' },
  'lead-forms': { label: 'Formulário', model: 'leadForm', field: 'title' },
  leads: { label: 'Lead' },
  'api-tokens': { label: 'Chave da API', model: 'apiToken', field: 'name' },
  'wa-links': { label: 'Link de WhatsApp', model: 'waLink', field: 'title' },
  'tenant-settings': { label: 'Configurações da empresa' },
};

/** Nunca guarda senhas, tokens ou chaves no registro. */
export function sanitize(body: unknown, depth = 0): unknown {
  if (depth > 4 || body === null || typeof body !== 'object') return body;
  if (Array.isArray(body)) return body.slice(0, 50).map((v) => sanitize(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) {
    out[k] = /pass|token|secret|key|hash/i.test(k) ? '••••' : sanitize(v, depth + 1);
  }
  return out;
}

type AuditCtx = { entity: string; entityId: number | null; label: string | null; tenantId: number | null };
declare module 'fastify' {
  interface FastifyRequest {
    auditCtx?: AuditCtx;
  }
}

/** Liga o registro automático de exclusões (DELETE) e alterações (PUT/PATCH). */
export function registerAudit(app: FastifyInstance) {
  app.addHook('preHandler', async (req: FastifyRequest) => {
    if (!['DELETE', 'PUT', 'PATCH'].includes(req.method)) return;
    const seg = (req.routeOptions.url ?? '').split('/')[1] ?? '';
    const def = ENTITIES[seg];
    if (!def) return;
    const rawId = (req.params as { id?: string } | undefined)?.id;
    const id = rawId && /^\d+$/.test(rawId) ? Number(rawId) : null;
    let label: string | null = null;
    let tenantId: number | null = null;
    if (def.model && id) {
      const delegate = (app.prisma as unknown as Record<string, { findUnique: (a: unknown) => Promise<Record<string, unknown> | null> }>)[def.model];
      const rec = await delegate.findUnique({ where: { id }, select: { tenantId: true, [def.field!]: true } }).catch(() => null);
      if (rec) {
        label = String(rec[def.field!] ?? '').slice(0, 200) || null;
        tenantId = rec.tenantId as number;
      }
    }
    req.auditCtx = { entity: def.label, entityId: id, label, tenantId };
  });

  app.addHook('onResponse', async (req, reply) => {
    const ctx = req.auditCtx;
    if (!ctx || reply.statusCode >= 300) return;
    let user: { sub: number; tenantId: number } | undefined;
    try {
      user = req.user as { sub: number; tenantId: number } | undefined;
    } catch {
      return;
    }
    if (!user?.tenantId) return;
    const tenantId = ctx.tenantId ?? user.tenantId;
    try {
      const actor = await app.prisma.user.findUnique({ where: { id: user.sub }, select: { name: true } });
      const action = req.method === 'DELETE' ? 'DELETE' : 'UPDATE';
      await app.prisma.auditLog.create({
        data: {
          tenantId,
          userId: user.sub,
          userName: actor?.name ?? null,
          action,
          entity: ctx.entity,
          entityId: ctx.entityId,
          label: ctx.label,
          details: action === 'UPDATE' && req.body && typeof req.body === 'object' ? (sanitize(req.body) as object) : undefined,
        },
      });
    } catch (e) {
      req.log.warn({ err: e }, 'falha ao gravar registro de auditoria');
    }
  });
}
