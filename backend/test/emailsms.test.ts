import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { bearer, login, makeApp, resetDb } from './helpers.js';
import { fakeWuzapi } from './fakes.js';
import { scenario } from './scenario.js';
import { prisma } from '../src/db.js';
import { setMailDriver, type InMail, type OutMail } from '../src/services/mail.js';
import { runEmailPolling } from '../src/services/channels.js';
import { smsSegments } from '../src/services/sms.js';

// ---------- Servidor de e-mail simulado ----------
const outbox: OutMail[] = [];
let inbox: InMail[] = [];
let smtpFails = false;
setMailDriver({
  async send(_cfg, msg) {
    if (smtpFails) throw new Error('auth failed');
    outbox.push(msg);
    return { messageId: `<out-${outbox.length}@whabixx.test>` };
  },
  async verifySmtp() {
    if (smtpFails) throw new Error('auth failed');
  },
  async lastUid() {
    return inbox.reduce((m, x) => Math.max(m, x.uid), 0);
  },
  async fetchSince(_cfg, uid) {
    return inbox.filter((m) => m.uid > uid);
  },
});

// ---------- Twilio simulado ----------
const twilioCalls: { auth: string; body: URLSearchParams }[] = [];
let twilioFail = false;
const twilio = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    twilioCalls.push({ auth: String(req.headers.authorization), body: new URLSearchParams(raw) });
    res.writeHead(twilioFail ? 400 : 201, { 'content-type': 'application/json' });
    res.end(JSON.stringify(twilioFail ? { message: 'Número inválido' } : { sid: `SM${twilioCalls.length}` }));
  });
});

let app: FastifyInstance;
beforeAll(async () => {
  await new Promise<void>((r) => twilio.listen(0, '127.0.0.1', r));
  app = await makeApp({ TWILIO_API_URL: `http://127.0.0.1:${(twilio.address() as AddressInfo).port}`, FRONTEND_URL: 'https://app.whabixx.test' });
});
afterAll(async () => {
  await app.close();
  await new Promise((r) => twilio.close(r));
  setMailDriver(null);
});
beforeEach(async () => {
  await resetDb();
  outbox.length = 0;
  inbox = [];
  smtpFails = false;
  twilioCalls.length = 0;
  twilioFail = false;
});

describe('e-mail como canal', () => {
  it('conecta a caixa, vira atendimento só com e-mails novos e responde no mesmo assunto', async () => {
    const wuz = await fakeWuzapi('ADM');
    try {
      const { adm, agent, s } = await scenario(app, wuz);
      await prisma.plan.update({ where: { id: s.plan.id }, data: { maxConnections: 5 } });
      inbox = [{ uid: 10, messageId: '<antigo@x>', fromAddress: 'velho@cliente.test', text: 'antigo', date: new Date() }];
      const email = { user: 'contato@padaria.test', password: 'senha-app', fromName: 'Padaria', imapHost: 'imap.padaria.test', smtpHost: 'smtp.padaria.test' };

      smtpFails = true;
      expect((await app.inject({ method: 'POST', url: '/connections', headers: bearer(adm.token), payload: { name: 'E-mail', provider: 'EMAIL', email } })).statusCode).toBe(502);
      smtpFails = false;
      const c = await app.inject({ method: 'POST', url: '/connections', headers: bearer(adm.token), payload: { name: 'E-mail', provider: 'EMAIL', email } });
      expect(c.statusCode).toBe(201);
      expect(c.json()).toMatchObject({ status: 'CONNECTED', phone: 'contato@padaria.test', settings: { cursor: 10 } });
      expect(JSON.stringify(c.json())).not.toContain('senha-app');

      inbox.push({ uid: 11, messageId: '<pedido-1@cliente.test>', fromAddress: 'Joana@Cliente.test', fromName: 'Joana Lima', subject: 'Orçamento de bolo', text: 'Quanto custa um bolo para 30 pessoas?\n\nEm seg, 1 de dez, Padaria escreveu:\n> mensagem antiga', date: new Date() });
      await runEmailPolling(app);
      await runEmailPolling(app);
      const t = await prisma.ticket.findFirstOrThrow({ include: { contact: true, messages: true } });
      expect(t.contact).toMatchObject({ number: 'em:joana@cliente.test', name: 'Joana Lima', email: 'joana@cliente.test' });
      expect(t.subject).toBe('Orçamento de bolo');
      expect(t.messages.map((m) => m.body)).toEqual(['Quanto custa um bolo para 30 pessoas?']);

      const r = await app.inject({ method: 'POST', url: `/tickets/${t.id}/messages`, headers: bearer(agent.token), payload: { body: 'Fica R$ 180,00!' } });
      expect(r.statusCode).toBe(201);
      expect(outbox.at(-1)).toMatchObject({ to: 'joana@cliente.test', subject: 'Re: Orçamento de bolo', text: 'Fica R$ 180,00!', inReplyTo: '<pedido-1@cliente.test>', from: '"Padaria" <contato@padaria.test>' });
    } finally {
      await wuz.close();
    }
  });
});

describe('esqueci minha senha', () => {
  it('envia o link pelo e-mail da plataforma e troca a senha uma única vez', async () => {
    const wuz = await fakeWuzapi('ADM');
    try {
      const { sup } = await scenario(app, wuz);
      // Sem SMTP configurado: responde igual, mas não envia.
      expect((await app.inject({ method: 'POST', url: '/auth/forgot', payload: { email: 'admin@acme.test' } })).json()).toEqual({ ok: true });
      expect(outbox).toHaveLength(0);

      await app.inject({ method: 'PUT', url: '/saas/mail', headers: bearer(sup.token), payload: { host: 'smtp.whabixx.test', port: 587, secure: false, user: 'no-reply', fromName: 'Whabixx', fromEmail: 'no-reply@whabixx.test', password: 'x' } });
      expect((await app.inject({ method: 'POST', url: '/auth/forgot', payload: { email: 'naoexiste@acme.test' } })).json()).toEqual({ ok: true });
      expect(outbox).toHaveLength(0);
      await app.inject({ method: 'POST', url: '/auth/forgot', payload: { email: 'admin@acme.test' } });
      expect(outbox).toHaveLength(1);
      const token = outbox[0].text.match(/redefinir-senha\/([\w-]+)/)![1];
      expect(outbox[0].text).toContain('https://app.whabixx.test/#/redefinir-senha/');

      const old = await login(app, 'admin@acme.test');
      expect((await app.inject({ method: 'POST', url: '/auth/reset', payload: { token, password: 'NovaSenha#2026' } })).statusCode).toBe(200);
      expect((await app.inject({ method: 'POST', url: '/auth/reset', payload: { token, password: 'Outra#2026' } })).json().code).toBe('RESET_INVALID');
      expect((await app.inject({ method: 'POST', url: '/auth/refresh', payload: { refreshToken: old.refreshToken } })).statusCode).toBe(401);
      await login(app, 'admin@acme.test', 'NovaSenha#2026');
    } finally {
      await wuz.close();
    }
  });
});

describe('SMS com créditos', () => {
  it('conta partes da mensagem', () => {
    expect(smsSegments('Oi')).toBe(1);
    expect(smsSegments('a'.repeat(160))).toBe(1);
    expect(smsSegments('a'.repeat(161))).toBe(2);
    expect(smsSegments('Promoção 😀')).toBe(1);
    expect(smsSegments('ç'.repeat(71))).toBe(2); // "ç" fora do alfabeto padrão: 70 por SMS
  });

  it('compra por fatura, envia cobrando créditos e não cobra quando falha', async () => {
    const wuz = await fakeWuzapi('ADM');
    try {
      const { adm, agent, sup, s } = await scenario(app, wuz);
      expect((await app.inject({ method: 'POST', url: '/sms/send', headers: bearer(agent.token), payload: { to: '11999998888', body: 'Oi' } })).json().code).toBe('SMS_NO_CREDITS');

      await app.inject({ method: 'PUT', url: '/saas/sms', headers: bearer(sup.token), payload: { provider: 'twilio', accountSid: 'AC123', from: '+15550001111', secret: 'tok', packs: [{ credits: 100, priceCents: 1500 }] } });
      const inv = (await app.inject({ method: 'POST', url: '/sms/buy', headers: bearer(adm.token), payload: { pack: 0 } })).json();
      expect(inv).toMatchObject({ kind: 'sms', smsCredits: 100, amountCents: 1500 });
      expect((await app.inject({ method: 'GET', url: '/sms', headers: bearer(agent.token) })).json()).toMatchObject({ enabled: true, balance: 0 });
      await app.inject({ method: 'POST', url: `/saas/invoices/${inv.id}/mark-paid`, headers: bearer(sup.token) });
      expect((await app.inject({ method: 'GET', url: '/sms', headers: bearer(agent.token) })).json().balance).toBe(100);
      // Pagar créditos não mexe no vencimento do plano.
      expect((await prisma.tenant.findUniqueOrThrow({ where: { id: s.acme.id } })).dueDate).toBeNull();

      const ok = await app.inject({ method: 'POST', url: '/sms/send', headers: bearer(agent.token), payload: { to: '(11) 99999-8888', body: 'a'.repeat(200) } });
      expect(ok.statusCode).toBe(201);
      expect(ok.json()).toMatchObject({ status: 'SENT', segments: 2, balance: 98 });
      expect(twilioCalls[0].body.get('To')).toBe('+5511999998888');
      expect(twilioCalls[0].auth).toBe(`Basic ${Buffer.from('AC123:tok').toString('base64')}`);

      twilioFail = true;
      const bad = await app.inject({ method: 'POST', url: '/sms/send', headers: bearer(agent.token), payload: { to: '11999998888', body: 'Oi' } });
      expect(bad.statusCode).toBe(502);
      expect((await app.inject({ method: 'GET', url: '/sms', headers: bearer(agent.token) })).json().balance).toBe(98);
      const hist = (await app.inject({ method: 'GET', url: '/sms/messages', headers: bearer(adm.token) })).json();
      expect(hist.items.map((m: { status: string }) => m.status)).toEqual(['FAILED', 'SENT']);

      await app.inject({ method: 'POST', url: `/saas/tenants/${s.acme.id}/sms-credits`, headers: bearer(sup.token), payload: { delta: 10, note: 'Cortesia' } });
      expect((await app.inject({ method: 'GET', url: '/sms', headers: bearer(agent.token) })).json().balance).toBe(108);
    } finally {
      await wuz.close();
    }
  });
});
