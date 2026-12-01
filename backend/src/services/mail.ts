import type { FastifyInstance } from 'fastify';
import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { getConfig, getSecret } from './sysconfig.js';

export interface SmtpCfg { host: string; port: number; secure: boolean; user: string; password: string }
export interface ImapCfg { host: string; port: number; secure: boolean; user: string; password: string }
export interface OutMail { from: string; to: string; subject: string; text: string; inReplyTo?: string; references?: string[] }
export interface InMail { uid: number; messageId?: string; fromAddress: string; fromName?: string; subject?: string; text: string; date: Date }

/** Quem fala com os servidores de e-mail. Nos testes é trocado por um simulado. */
export interface MailDriver {
  send(cfg: SmtpCfg, msg: OutMail): Promise<{ messageId?: string }>;
  verifySmtp(cfg: SmtpCfg): Promise<void>;
  /** Maior UID já existente na caixa (para não importar e-mails antigos). */
  lastUid(cfg: ImapCfg): Promise<number>;
  fetchSince(cfg: ImapCfg, uid: number): Promise<InMail[]>;
}

const smtpTransport = (c: SmtpCfg) =>
  nodemailer.createTransport({ host: c.host, port: c.port, secure: c.secure, auth: { user: c.user, pass: c.password }, connectionTimeout: 15000, greetingTimeout: 15000 });
const imapClient = (c: ImapCfg) => new ImapFlow({ host: c.host, port: c.port, secure: c.secure, auth: { user: c.user, pass: c.password }, logger: false, socketTimeout: 30000 });

const realDriver: MailDriver = {
  async send(cfg, msg) {
    const info = await smtpTransport(cfg).sendMail({ from: msg.from, to: msg.to, subject: msg.subject, text: msg.text, inReplyTo: msg.inReplyTo, references: msg.references });
    return { messageId: info.messageId };
  },
  async verifySmtp(cfg) {
    await smtpTransport(cfg).verify();
  },
  async lastUid(cfg) {
    const client = imapClient(cfg);
    await client.connect();
    try {
      const box = await client.mailboxOpen('INBOX', { readOnly: true });
      return Math.max(0, Number(box.uidNext ?? 1) - 1);
    } finally {
      await client.logout().catch(() => {});
    }
  },
  async fetchSince(cfg, uid) {
    const client = imapClient(cfg);
    await client.connect();
    const out: InMail[] = [];
    try {
      await client.mailboxOpen('INBOX', { readOnly: true });
      for await (const m of client.fetch({ uid: `${uid + 1}:*` }, { uid: true, source: true }, { uid: true })) {
        if (!m.source || m.uid <= uid) continue;
        const p = await simpleParser(m.source);
        const from = p.from?.value?.[0];
        if (!from?.address) continue;
        out.push({ uid: m.uid, messageId: p.messageId ?? undefined, fromAddress: from.address, fromName: from.name || undefined, subject: p.subject ?? undefined, text: p.text ?? '', date: p.date ?? new Date() });
        if (out.length >= 50) break;
      }
    } finally {
      await client.logout().catch(() => {});
    }
    return out;
  },
};

let driver: MailDriver = realDriver;
/** Só para testes. */
export const setMailDriver = (d: MailDriver | null) => {
  driver = d ?? realDriver;
};
export const mailDriver = () => driver;

/** Tira do corpo a parte citada da conversa anterior ("Em ... escreveu:", linhas com ">"). */
export function stripQuoted(text: string) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  for (const l of lines) {
    if (/^(Em .+ escreveu:|On .+ wrote:|-----Original Message-----|De: .+)$/i.test(l.trim())) break;
    if (l.trim().startsWith('>')) continue;
    out.push(l);
  }
  return out.join('\n').trim() || text.trim();
}

// ---------------- E-mail da plataforma (Painel SaaS) ----------------
export const PLATFORM_MAIL_KEY = 'mail.platform';
export const PLATFORM_MAIL_SECRET = 'mail.platform.password';
export const platformMailDefaults = { host: '', port: 587, secure: false, user: '', fromName: 'Whabixx', fromEmail: '' };

export async function platformMailReady(app: FastifyInstance) {
  const c = await getConfig(app.prisma, PLATFORM_MAIL_KEY, platformMailDefaults);
  return !!(c.host && c.user && c.fromEmail && (await getSecret(app.prisma, app.cipher, PLATFORM_MAIL_SECRET)));
}

/** Envia um e-mail do sistema (troca de senha, avisos). Erro se o SMTP não estiver configurado. */
export async function sendSystemMail(app: FastifyInstance, to: string, subject: string, text: string) {
  const c = await getConfig(app.prisma, PLATFORM_MAIL_KEY, platformMailDefaults);
  const password = await getSecret(app.prisma, app.cipher, PLATFORM_MAIL_SECRET);
  if (!c.host || !c.user || !c.fromEmail || !password) throw new Error('E-mail da plataforma não configurado');
  return driver.send({ host: c.host, port: c.port, secure: c.secure, user: c.user, password }, { from: `"${c.fromName.replace(/"/g, '')}" <${c.fromEmail}>`, to, subject, text });
}
