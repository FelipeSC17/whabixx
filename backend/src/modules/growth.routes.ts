import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Prisma } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { atLeast, authenticate } from '../auth/guards.js';
import { AppError, badRequest, notFound } from '../errors.js';
import { normalizePhone } from '../services/agenda.js';
import { sendToContact } from '../services/scheduler.js';
import { ensureDefaultPipeline } from './crm.routes.js';

const idParam = z.object({ id: z.coerce.number().int().positive() });
const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use só letras minúsculas, números e hífen').min(3).max(60);
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const phoneOk = (n: string) => /^\d{12,15}$/.test(n);

const fieldSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,30}$/, 'Campo: use letras minúsculas, números e _'),
  label: z.string().trim().min(1).max(80),
  type: z.enum(['text', 'email', 'phone', 'textarea', 'select']),
  required: z.boolean().default(false),
  options: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
});
const formBody = z.object({
  slug,
  title: z.string().trim().min(1).max(100),
  description: z.string().max(1000).nullable().optional(),
  fields: z.array(fieldSchema).min(1).max(20).refine((f) => new Set(f.map((x) => x.key)).size === f.length, 'Dois campos com o mesmo código'),
  successMessage: z.string().trim().min(1).max(500).default('Recebemos seus dados! Em breve entraremos em contato.'),
  tagIds: z.array(z.number().int().positive()).max(20).default([]),
  createDeal: z.boolean().default(false),
  active: z.boolean().default(true),
});
const linkBody = z.object({
  slug,
  name: z.string().trim().min(1).max(80),
  destination: z.string().trim().url().max(2000).refine((u) => /^https?:\/\//i.test(u), 'Use um endereço http(s)'),
  utmSource: z.string().trim().max(60).nullable().optional(),
  utmMedium: z.string().trim().max(60).nullable().optional(),
  utmCampaign: z.string().trim().max(80).nullable().optional(),
});

/** API de mensagens, links rastreáveis e formulários de captura. */
export async function growthRoutes(app: FastifyInstance) {
  const { prisma, config } = app;
  const limit = (max: number) => ({ rateLimit: { max: config.NODE_ENV === 'test' ? 10_000 : max, timeWindow: '1 minute' } });

  // ===================== Público =====================

  /** Link rastreável: registra o clique e redireciona (com UTM). */
  app.get('/t/:slug', { config: limit(240) }, async (req, reply) => {
    const { slug: s } = z.object({ slug: z.string().max(80) }).parse(req.params);
    const link = await prisma.trackingLink.findUnique({ where: { slug: s.toLowerCase() } });
    if (!link) return reply.code(404).type('text/html; charset=utf-8').send('<h1>Link não encontrado</h1>');
    const ua = String(req.headers['user-agent'] ?? '');
    let referer: string | null = null;
    try {
      referer = req.headers.referer ? new URL(String(req.headers.referer)).hostname.slice(0, 120) : null;
    } catch {
      referer = null;
    }
    await prisma.trackingClick.create({ data: { linkId: link.id, referer, device: /mobile|android|iphone|ipad/i.test(ua) ? 'celular' : 'computador' } });
    const url = new URL(link.destination);
    if (link.utmSource) url.searchParams.set('utm_source', link.utmSource);
    if (link.utmMedium) url.searchParams.set('utm_medium', link.utmMedium);
    if (link.utmCampaign) url.searchParams.set('utm_campaign', link.utmCampaign);
    return reply.redirect(url.toString(), 302);
  });

  const publicForm = async (s: string) => {
    const f = await prisma.leadForm.findUnique({ where: { slug: s.toLowerCase() } });
    const tenant = f ? await prisma.tenant.findUnique({ where: { id: f.tenantId }, select: { name: true, status: true } }) : null;
    if (!f || !f.active || tenant?.status !== 'ACTIVE') throw notFound('Formulário');
    return { f, company: tenant.name };
  };

  app.get('/public/forms/:slug', { config: limit(120) }, async (req) => {
    const { f, company } = await publicForm(z.object({ slug: z.string().max(80) }).parse(req.params).slug);
    return { title: f.title, description: f.description, fields: f.fields, company };
  });

  app.post('/public/forms/:slug', { config: limit(10) }, async (req, reply) => {
    const { f } = await publicForm(z.object({ slug: z.string().max(80) }).parse(req.params).slug);
    const body = z.object({ values: z.record(z.string(), z.string().max(4000)), source: z.string().max(200).optional() }).parse(req.body);
    const fields = z.array(fieldSchema).parse(f.fields);
    const data: Record<string, string> = {};
    const issues: string[] = [];
    for (const fd of fields) {
      const v = (body.values[fd.key] ?? '').trim();
      if (!v) {
        if (fd.required) issues.push(`Preencha "${fd.label}"`);
        continue;
      }
      if (fd.type === 'email' && !z.string().email().safeParse(v).success) issues.push(`"${fd.label}" não parece um e-mail`);
      if (fd.type === 'phone' && !phoneOk(normalizePhone(v))) issues.push(`"${fd.label}": informe o número com DDD`);
      if (fd.type === 'select' && fd.options && !fd.options.includes(v)) issues.push(`Escolha uma opção válida em "${fd.label}"`);
      data[fd.key] = fd.type === 'phone' ? normalizePhone(v) : v;
    }
    if (issues.length) throw badRequest('FORM_INVALID', issues.join('. '));

    const phoneField = fields.find((x) => x.type === 'phone' && data[x.key]);
    const emailField = fields.find((x) => x.type === 'email' && data[x.key]);
    const nameField = fields.find((x) => /nome|name/i.test(x.key) || /nome/i.test(x.label));
    const name = (nameField && data[nameField.key]) || (emailField && data[emailField.key]) || 'Lead do formulário';
    let contactId: number | null = null;
    if (phoneField) {
      const number = data[phoneField.key];
      const tagIds = z.array(z.number()).parse(f.tagIds);
      const validTags = tagIds.length ? await prisma.tag.findMany({ where: { id: { in: tagIds }, tenantId: f.tenantId }, select: { id: true } }) : [];
      const contact = await prisma.contact.upsert({
        where: { tenantId_number: { tenantId: f.tenantId, number } },
        update: { tags: { connect: validTags } },
        create: { tenantId: f.tenantId, number, name, email: emailField ? data[emailField.key] : null, tags: { connect: validTags } },
      });
      contactId = contact.id;
    }
    const lead = await prisma.lead.create({ data: { tenantId: f.tenantId, formId: f.id, data, contactId, source: body.source?.slice(0, 200) || null } });
    if (f.createDeal) {
      await ensureDefaultPipeline(prisma, f.tenantId);
      const p = await prisma.pipeline.findFirst({ where: { tenantId: f.tenantId }, orderBy: [{ position: 'asc' }, { id: 'asc' }], include: { stages: { orderBy: { position: 'asc' }, take: 1 } } });
      if (p?.stages[0]) {
        await prisma.deal.create({
          data: { tenantId: f.tenantId, pipelineId: p.id, stageId: p.stages[0].id, title: `${f.title}: ${name}`.slice(0, 120), contactId, notes: Object.entries(data).map(([k, v]) => `${k}: ${v}`).join('\n') },
        });
      }
    }
    app.realtime.toTenant(f.tenantId, 'lead:new', { id: lead.id, formId: f.id });
    return reply.code(201).send({ ok: true, message: f.successMessage });
  });

  // ===================== API de mensagens (chave de API) =====================
  app.register(async (v1) => {
    v1.addHook('preHandler', async (req: FastifyRequest) => {
      const auth = String(req.headers.authorization ?? '');
      const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
      if (!token.startsWith('wbx_')) throw new AppError(401, 'UNAUTHORIZED', 'Envie a chave da API no cabeçalho Authorization: Bearer wbx_...');
      const row = await prisma.apiToken.findUnique({ where: { tokenHash: sha(token) } });
      if (!row || row.revokedAt) throw new AppError(401, 'UNAUTHORIZED', 'Chave da API inválida ou revogada');
      const tenant = await prisma.tenant.findUnique({ where: { id: row.tenantId }, select: { status: true } });
      if (tenant?.status !== 'ACTIVE') throw new AppError(403, 'TENANT_BLOCKED', 'Empresa bloqueada ou inativa');
      (req as FastifyRequest & { apiTenantId: number }).apiTenantId = row.tenantId;
      if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) await prisma.apiToken.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } });
    });
    const tid = (req: FastifyRequest) => (req as FastifyRequest & { apiTenantId: number }).apiTenantId;
    const apiLimit = limit(120);

    v1.get('/v1/connections', { config: apiLimit }, async (req) =>
      (await prisma.connection.findMany({ where: { tenantId: tid(req) }, orderBy: { id: 'asc' } })).map((c) => ({ id: c.id, name: c.name, channel: c.provider, status: c.status, isDefault: c.isDefault })),
    );

    v1.post('/v1/messages', { config: apiLimit }, async (req, reply) => {
      const b = z.object({ number: z.string().trim().min(8).max(25), body: z.string().trim().min(1).max(4096), connectionId: z.number().int().positive().optional(), name: z.string().trim().max(80).optional() }).parse(req.body);
      const number = normalizePhone(b.number);
      if (!phoneOk(number)) throw badRequest('BAD_NUMBER', 'Número inválido: informe com DDD (e DDI, se não for do Brasil)');
      const conn = b.connectionId
        ? await prisma.connection.findFirst({ where: { id: b.connectionId, tenantId: tid(req) } })
        : await prisma.connection.findFirst({ where: { tenantId: tid(req), status: 'CONNECTED', provider: { in: ['WUZAPI', 'EVOLUTION'] } }, orderBy: [{ isDefault: 'desc' }, { id: 'asc' }] });
      if (!conn) throw badRequest('NO_CONNECTION', 'Nenhuma conexão de WhatsApp conectada');
      if (conn.status !== 'CONNECTED') throw badRequest('CONNECTION_OFFLINE', `A conexão "${conn.name}" não está conectada`);
      const contact = await prisma.contact.upsert({ where: { tenantId_number: { tenantId: tid(req), number } }, update: {}, create: { tenantId: tid(req), number, name: b.name || number } });
      const msg = await sendToContact(app, conn, contact, b.body, 'API');
      return reply.code(201).send({ messageId: msg.id, ticketId: msg.ticketId, contactId: contact.id });
    });

    v1.get('/v1/contacts', { config: apiLimit }, async (req) => {
      const q = z.object({ number: z.string().optional(), search: z.string().trim().max(80).optional() }).parse(req.query);
      return prisma.contact.findMany({
        where: { tenantId: tid(req), ...(q.number ? { number: normalizePhone(q.number) } : {}), ...(q.search ? { name: { contains: q.search, mode: 'insensitive' } } : {}) },
        take: 100,
        orderBy: { id: 'desc' },
        select: { id: true, name: true, number: true, email: true, createdAt: true, tags: { select: { name: true } } },
      });
    });

    v1.post('/v1/contacts', { config: apiLimit }, async (req, reply) => {
      const b = z.object({ name: z.string().trim().min(1).max(120), number: z.string().trim().min(8).max(25), email: z.string().email().optional(), tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]) }).parse(req.body);
      const number = normalizePhone(b.number);
      if (!phoneOk(number)) throw badRequest('BAD_NUMBER', 'Número inválido');
      const tags = [];
      for (const name of b.tags) {
        tags.push((await prisma.tag.findFirst({ where: { tenantId: tid(req), name } })) ?? (await prisma.tag.create({ data: { tenantId: tid(req), name } })));
      }
      const c = await prisma.contact.upsert({
        where: { tenantId_number: { tenantId: tid(req), number } },
        update: { name: b.name, ...(b.email ? { email: b.email } : {}), tags: { connect: tags.map((t) => ({ id: t.id })) } },
        create: { tenantId: tid(req), number, name: b.name, email: b.email ?? null, tags: { connect: tags.map((t) => ({ id: t.id })) } },
        select: { id: true, name: true, number: true, email: true, tags: { select: { name: true } } },
      });
      return reply.code(201).send(c);
    });
  });

  // ===================== Painel da empresa =====================
  app.register(async (a) => {
    a.addHook('preHandler', authenticate);
    const tenant = (req: FastifyRequest) => req.user.tenantId;

    // ----- Chaves da API -----
    a.get('/api-tokens', { preHandler: atLeast('ADMIN') }, async (req) =>
      prisma.apiToken.findMany({ where: { tenantId: tenant(req) }, orderBy: { id: 'desc' }, select: { id: true, name: true, prefix: true, lastUsedAt: true, revokedAt: true, createdAt: true } }),
    );
    a.post('/api-tokens', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
      const { name } = z.object({ name: z.string().trim().min(1).max(60) }).parse(req.body);
      const token = `wbx_${randomBytes(24).toString('base64url')}`;
      const row = await prisma.apiToken.create({ data: { tenantId: tenant(req), name, tokenHash: sha(token), prefix: token.slice(0, 10) } });
      // A chave completa só aparece agora.
      return reply.code(201).send({ id: row.id, name: row.name, prefix: row.prefix, token });
    });
    a.delete('/api-tokens/:id', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
      const { id } = idParam.parse(req.params);
      const r = await prisma.apiToken.updateMany({ where: { id, tenantId: tenant(req), revokedAt: null }, data: { revokedAt: new Date() } });
      if (!r.count) throw notFound('Chave');
      return reply.code(204).send();
    });

    // ----- Links rastreáveis -----
    const slugFree = async (model: 'trackingLink' | 'leadForm', s: string, ignoreId?: number) => {
      const other = model === 'trackingLink' ? await prisma.trackingLink.findUnique({ where: { slug: s } }) : await prisma.leadForm.findUnique({ where: { slug: s } });
      if (other && other.id !== ignoreId) throw new AppError(409, 'SLUG_TAKEN', 'Este endereço já está em uso, escolha outro');
    };
    a.get('/tracking-links', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
      const links = await prisma.trackingLink.findMany({ where: { tenantId: tenant(req) }, orderBy: { id: 'desc' }, include: { _count: { select: { clicks: true } } } });
      const week = new Date(Date.now() - 7 * 86_400_000);
      const recent = await prisma.trackingClick.groupBy({ by: ['linkId'], where: { linkId: { in: links.map((l) => l.id) }, createdAt: { gte: week } }, _count: true });
      return links.map(({ _count, ...l }) => ({ ...l, clicks: _count.clicks, clicks7d: recent.find((r) => r.linkId === l.id)?._count ?? 0 }));
    });
    a.post('/tracking-links', { preHandler: atLeast('SUPERVISOR') }, async (req, reply) => {
      const b = linkBody.parse(req.body);
      await slugFree('trackingLink', b.slug);
      return reply.code(201).send(await prisma.trackingLink.create({ data: { ...b, tenantId: tenant(req) } }));
    });
    a.put('/tracking-links/:id', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
      const { id } = idParam.parse(req.params);
      const b = linkBody.parse(req.body);
      if (!(await prisma.trackingLink.findFirst({ where: { id, tenantId: tenant(req) } }))) throw notFound('Link');
      await slugFree('trackingLink', b.slug, id);
      return prisma.trackingLink.update({ where: { id }, data: b });
    });
    a.delete('/tracking-links/:id', { preHandler: atLeast('SUPERVISOR') }, async (req, reply) => {
      const { id } = idParam.parse(req.params);
      if (!(await prisma.trackingLink.findFirst({ where: { id, tenantId: tenant(req) } }))) throw notFound('Link');
      await prisma.trackingLink.delete({ where: { id } });
      return reply.code(204).send();
    });
    a.get('/tracking-links/:id/stats', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
      const { id } = idParam.parse(req.params);
      const { days } = z.object({ days: z.coerce.number().int().min(1).max(365).default(30) }).parse(req.query);
      const link = await prisma.trackingLink.findFirst({ where: { id, tenantId: tenant(req) } });
      if (!link) throw notFound('Link');
      const since = new Date(Date.now() - days * 86_400_000);
      const clicks = await prisma.trackingClick.findMany({ where: { linkId: id, createdAt: { gte: since } }, select: { createdAt: true, referer: true, device: true } });
      const count = (key: (c: (typeof clicks)[number]) => string) => {
        const m = new Map<string, number>();
        for (const c of clicks) m.set(key(c), (m.get(key(c)) ?? 0) + 1);
        return [...m.entries()].map(([nome, total]) => ({ nome, total })).sort((x, y) => y.total - x.total);
      };
      const byDay = new Map<string, number>();
      for (let i = days - 1; i >= 0; i--) byDay.set(new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10), 0);
      for (const c of clicks) {
        const d = c.createdAt.toISOString().slice(0, 10);
        if (byDay.has(d)) byDay.set(d, byDay.get(d)! + 1);
      }
      return {
        link,
        total: clicks.length,
        byDay: [...byDay.entries()].map(([dia, total]) => ({ dia, total })),
        byReferer: count((c) => c.referer || 'Acesso direto').slice(0, 10),
        byDevice: count((c) => c.device || 'desconhecido'),
      };
    });

    // ----- Formulários e leads -----
    a.get('/lead-forms', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
      const forms = await prisma.leadForm.findMany({ where: { tenantId: tenant(req) }, orderBy: { id: 'desc' }, include: { _count: { select: { leads: true } } } });
      return forms.map(({ _count, ...f }) => ({ ...f, leads: _count.leads }));
    });
    a.post('/lead-forms', { preHandler: atLeast('SUPERVISOR') }, async (req, reply) => {
      const b = formBody.parse(req.body);
      await slugFree('leadForm', b.slug);
      return reply.code(201).send(await prisma.leadForm.create({ data: { ...b, fields: b.fields as Prisma.InputJsonValue, tagIds: b.tagIds, tenantId: tenant(req) } }));
    });
    a.put('/lead-forms/:id', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
      const { id } = idParam.parse(req.params);
      const b = formBody.parse(req.body);
      if (!(await prisma.leadForm.findFirst({ where: { id, tenantId: tenant(req) } }))) throw notFound('Formulário');
      await slugFree('leadForm', b.slug, id);
      return prisma.leadForm.update({ where: { id }, data: { ...b, fields: b.fields as Prisma.InputJsonValue, tagIds: b.tagIds } });
    });
    a.delete('/lead-forms/:id', { preHandler: atLeast('SUPERVISOR') }, async (req, reply) => {
      const { id } = idParam.parse(req.params);
      if (!(await prisma.leadForm.findFirst({ where: { id, tenantId: tenant(req) } }))) throw notFound('Formulário');
      await prisma.leadForm.delete({ where: { id } });
      return reply.code(204).send();
    });
    a.get('/leads', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
      const q = z.object({ formId: z.coerce.number().int().positive().optional() }).parse(req.query);
      return prisma.lead.findMany({
        where: { tenantId: tenant(req), ...(q.formId ? { formId: q.formId } : {}) },
        orderBy: { id: 'desc' },
        take: 500,
        include: { form: { select: { id: true, title: true, fields: true } } },
      });
    });
    a.delete('/leads/:id', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
      const { id } = idParam.parse(req.params);
      const r = await prisma.lead.deleteMany({ where: { id, tenantId: tenant(req) } });
      if (!r.count) throw notFound('Lead');
      return reply.code(204).send();
    });
  });
}
