import type { FastifyInstance, FastifyRequest } from 'fastify';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { atLeast, authenticate } from '../auth/guards.js';
import { badRequest, notFound } from '../errors.js';
import { normalizePhone } from '../services/agenda.js';
import { pushToGateway } from '../services/billing.js';
import { PLATFORM_MAIL_KEY, PLATFORM_MAIL_SECRET, platformMailDefaults, platformMailReady, sendSystemMail } from '../services/mail.js';
import { SMS_KEY, SMS_SECRET, sendSms, smsBalance, smsDefaults, smsSegments } from '../services/sms.js';
import { getConfig, getSecret, hasSecret, setConfig, setSecret } from '../services/sysconfig.js';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const idParam = z.object({ id: z.coerce.number().int().positive() });

/** E-mail da plataforma ("Esqueci minha senha") e SMS com créditos. */
export async function mailSmsRoutes(app: FastifyInstance) {
  const { prisma, config, cipher } = app;
  const limit = (max: number) => ({ rateLimit: { max: config.NODE_ENV === 'test' ? 10_000 : max, timeWindow: '15 minutes' } });
  const appUrl = config.FRONTEND_URL.split(',')[0].trim().replace(/\/+$/, '');

  // ================= Esqueci minha senha (público) =================
  /** Sempre responde igual (não revela se o e-mail existe). */
  app.post('/auth/forgot', { config: limit(5) }, async (req) => {
    const { email } = z.object({ email: z.string().email().toLowerCase() }).parse(req.body);
    const user = await prisma.user.findUnique({ where: { email } });
    if (user?.isActive && (await platformMailReady(app))) {
      const token = randomBytes(32).toString('base64url');
      await prisma.passwordReset.create({ data: { userId: user.id, tokenHash: sha(token), expiresAt: new Date(Date.now() + 60 * 60_000) } });
      const { appName } = await getConfig(prisma, 'branding', { appName: 'Whabixx' });
      await sendSystemMail(
        app,
        user.email,
        `${appName}: troca de senha`,
        `Olá, ${user.name.split(' ')[0]}!\n\nRecebemos um pedido para trocar a sua senha. Para criar uma nova, abra o link abaixo (vale por 1 hora):\n\n${appUrl}/#/redefinir-senha/${token}\n\nSe não foi você, ignore este e-mail: sua senha continua a mesma.\n\n${appName}`,
      ).catch((e) => req.log.error({ err: e }, 'falha ao enviar e-mail de troca de senha'));
    }
    return { ok: true };
  });

  app.post('/auth/reset', { config: limit(10) }, async (req) => {
    const b = z.object({ token: z.string().min(20).max(200), password: z.string().min(8).max(200) }).parse(req.body);
    const pr = await prisma.passwordReset.findUnique({ where: { tokenHash: sha(b.token) } });
    if (!pr || pr.usedAt || pr.expiresAt < new Date()) throw badRequest('RESET_INVALID', 'Este link expirou ou já foi usado. Peça um novo em "Esqueci minha senha".');
    await prisma.$transaction([
      prisma.user.update({ where: { id: pr.userId }, data: { passwordHash: await bcrypt.hash(b.password, 10) } }),
      prisma.passwordReset.update({ where: { id: pr.id }, data: { usedAt: new Date() } }),
      // Por segurança, sai de todos os aparelhos.
      prisma.refreshToken.updateMany({ where: { userId: pr.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    return { ok: true };
  });

  // ================= Plataforma (SUPER) =================
  app.register(async (s) => {
    s.addHook('preHandler', authenticate);
    s.addHook('preHandler', atLeast('SUPER'));

    s.get('/saas/mail', async () => ({ ...(await getConfig(prisma, PLATFORM_MAIL_KEY, platformMailDefaults)), passwordSet: await hasSecret(prisma, PLATFORM_MAIL_SECRET) }));
    s.put('/saas/mail', async (req) => {
      const b = z
        .object({
          host: z.string().trim().max(200), port: z.number().int().min(1).max(65535), secure: z.boolean(),
          user: z.string().trim().max(200), fromName: z.string().trim().min(1).max(80), fromEmail: z.union([z.literal(''), z.string().email()]),
          password: z.string().max(300).optional(),
        })
        .parse(req.body);
      const { password, ...rest } = b;
      if (password) await setSecret(prisma, cipher, PLATFORM_MAIL_SECRET, password);
      await setConfig(prisma, PLATFORM_MAIL_KEY, rest);
      return { ok: true };
    });
    s.post('/saas/mail/test', async (req) => {
      const { to } = z.object({ to: z.string().email() }).parse(req.body);
      try {
        await sendSystemMail(app, to, 'Teste de e-mail', 'Se você recebeu esta mensagem, o envio de e-mails da plataforma está funcionando.');
      } catch (e) {
        throw badRequest('MAIL_FAILED', `Não foi possível enviar: ${(e as Error).message}`);
      }
      return { ok: true };
    });

    s.get('/saas/sms', async () => ({ ...(await getConfig(prisma, SMS_KEY, smsDefaults)), secretSet: await hasSecret(prisma, SMS_SECRET) }));
    s.put('/saas/sms', async (req) => {
      const b = z
        .object({
          provider: z.enum(['none', 'twilio', 'zenvia']), accountSid: z.string().trim().max(80), from: z.string().trim().max(40),
          packs: z.array(z.object({ credits: z.number().int().min(1).max(1_000_000), priceCents: z.number().int().min(100) })).min(1).max(8),
          secret: z.string().trim().max(300).optional(),
        })
        .parse(req.body);
      const { secret, ...rest } = b;
      if (secret) await setSecret(prisma, cipher, SMS_SECRET, secret);
      await setConfig(prisma, SMS_KEY, rest);
      return { ok: true };
    });
    /** Crédito/débito manual (cortesia, correção). */
    s.post('/saas/tenants/:id/sms-credits', async (req) => {
      const { id } = idParam.parse(req.params);
      const b = z.object({ delta: z.number().int().min(-1_000_000).max(1_000_000).refine((v) => v !== 0), note: z.string().trim().max(200).optional() }).parse(req.body);
      if (!(await prisma.tenant.findUnique({ where: { id } }))) throw notFound('Empresa');
      await prisma.smsLedger.create({ data: { tenantId: id, delta: b.delta, reason: 'adjust', note: b.note ?? null } });
      return { balance: await smsBalance(app, id) };
    });
  });

  // ================= Empresa: SMS =================
  app.register(async (a) => {
    a.addHook('preHandler', authenticate);
    const tid = (req: FastifyRequest) => req.user.tenantId;

    a.get('/sms', async (req) => {
      const c = await getConfig(prisma, SMS_KEY, smsDefaults);
      const ready = c.provider !== 'none' && !!c.from && !!(await getSecret(prisma, cipher, SMS_SECRET));
      return { enabled: ready, balance: await smsBalance(app, tid(req)), packs: c.packs };
    });

    a.get('/sms/messages', { preHandler: atLeast('SUPERVISOR') }, async (req) => {
      const [items, ledger] = await Promise.all([
        prisma.smsMessage.findMany({ where: { tenantId: tid(req) }, orderBy: { id: 'desc' }, take: 300 }),
        prisma.smsLedger.findMany({ where: { tenantId: tid(req), reason: { in: ['purchase', 'adjust'] } }, orderBy: { id: 'desc' }, take: 50 }),
      ]);
      const users = await prisma.user.findMany({ where: { tenantId: tid(req) }, select: { id: true, name: true } });
      return { items: items.map((m) => ({ ...m, userName: users.find((u) => u.id === m.userId)?.name ?? null })), purchases: ledger };
    });

    a.post('/sms/preview', async (req) => {
      const { body } = z.object({ body: z.string().max(1600) }).parse(req.body);
      return { segments: body ? smsSegments(body) : 0 };
    });

    a.post('/sms/send', { config: { rateLimit: { max: config.NODE_ENV === 'test' ? 10_000 : 30, timeWindow: '1 minute' } } }, async (req, reply) => {
      const b = z.object({ to: z.string().trim().max(25).optional(), contactId: z.number().int().positive().optional(), body: z.string().trim().min(1).max(1600) }).parse(req.body);
      let to = b.to ? normalizePhone(b.to) : '';
      let contactId: number | null = null;
      if (b.contactId) {
        const c = await prisma.contact.findFirst({ where: { id: b.contactId, tenantId: tid(req) } });
        if (!c) throw notFound('Contato');
        to = c.number;
        contactId = c.id;
      }
      if (!/^\d{12,15}$/.test(to)) throw badRequest('BAD_NUMBER', 'Informe um celular com DDD');
      const msg = await sendSms(app, tid(req), { to, body: b.body, userId: req.user.sub, contactId });
      if (msg.status === 'FAILED') return reply.code(502).send({ code: 'SMS_FAILED', message: `O SMS não saiu: ${msg.error}. Nenhum crédito foi cobrado.`, message_id: msg.id });
      return reply.code(201).send({ ...msg, balance: await smsBalance(app, tid(req)) });
    });

    /** Compra de créditos: gera uma fatura; os créditos entram quando ela é paga. */
    a.post('/sms/buy', { preHandler: atLeast('ADMIN') }, async (req, reply) => {
      const { pack } = z.object({ pack: z.number().int().min(0) }).parse(req.body);
      const c = await getConfig(prisma, SMS_KEY, smsDefaults);
      const p = c.packs[pack];
      if (!p) throw notFound('Pacote');
      const inv = await prisma.invoice.create({
        data: {
          tenantId: tid(req), kind: 'sms', smsCredits: p.credits, amountCents: p.priceCents, dueDate: new Date(Date.now() + 3 * 86_400_000),
          description: `Créditos de SMS (${p.credits.toLocaleString('pt-BR')})`,
        },
      });
      return reply.code(201).send(await pushToGateway(app, inv));
    });
  });

}
