import { mailDriver, stripQuoted, type ImapCfg, type SmtpCfg } from '../services/mail.js';
import { ProviderError, type InstanceRef, type LinkStatus, type ProviderEvent, type WhatsAppProvider } from './types.js';

type S = Record<string, unknown>;
const num = (v: unknown, d: number) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/**
 * E-mail como canal: recebe pela caixa de entrada (IMAP) e responde por SMTP no mesmo assunto.
 * Contato = "em:endereço". A senha fica cifrada (instanceToken); servidores e cursor ficam em settings.
 */
export class EmailProvider implements WhatsAppProvider {
  private cfgs(ref: { secret?: string | null; settings?: S }) {
    const s = ref.settings ?? {};
    const imap = (s.imap ?? {}) as S;
    const smtp = (s.smtp ?? {}) as S;
    const user = str(s.user);
    const password = ref.secret ?? '';
    return {
      imap: { host: str(imap.host), port: num(imap.port, 993), secure: imap.secure !== false, user, password } as ImapCfg,
      smtp: { host: str(smtp.host), port: num(smtp.port, 587), secure: smtp.secure === true, user, password } as SmtpCfg,
      from: s.fromName ? `"${str(s.fromName).replace(/"/g, '')}" <${user}>` : user,
    };
  }

  async createInstance(_key: string, _webhook: string, opts: S = {}) {
    const settings = {
      user: str(opts.user).toLowerCase(),
      fromName: str(opts.fromName) || null,
      imap: { host: str(opts.imapHost), port: num(opts.imapPort, 993), secure: opts.imapSecure !== false },
      smtp: { host: str(opts.smtpHost), port: num(opts.smtpPort, 587), secure: opts.smtpSecure === true },
      cursor: 0,
    };
    if (!settings.user || !settings.imap.host || !settings.smtp.host || !str(opts.token)) throw new ProviderError('EMAIL', 'informe e-mail, senha e os servidores IMAP e SMTP');
    const c = this.cfgs({ secret: str(opts.token), settings });
    try {
      await mailDriver().verifySmtp(c.smtp);
    } catch (e) {
      throw new ProviderError('EMAIL', `não consegui entrar no SMTP (${(e as Error).message})`);
    }
    try {
      // Começa do e-mail mais novo: não importa a caixa inteira.
      settings.cursor = await mailDriver().lastUid(c.imap);
    } catch (e) {
      throw new ProviderError('EMAIL', `não consegui entrar no IMAP (${(e as Error).message})`);
    }
    return { secret: str(opts.token), status: 'CONNECTED' as LinkStatus, phone: settings.user, settings };
  }

  async connect(ref: InstanceRef) {
    return this.status(ref);
  }
  async status(ref: InstanceRef): Promise<{ status: LinkStatus; phone?: string }> {
    try {
      await mailDriver().verifySmtp(this.cfgs(ref).smtp);
      return { status: 'CONNECTED' };
    } catch {
      return { status: 'DISCONNECTED' };
    }
  }
  async logout() {}
  async remove() {}

  async sendText(ref: InstanceRef, to: string, text: string, meta?: { subject?: string | null; inReplyTo?: string | null }) {
    const c = this.cfgs(ref);
    const subject = meta?.subject ? (/^re:/i.test(meta.subject) ? meta.subject : `Re: ${meta.subject}`) : 'Atendimento';
    const r = await mailDriver().send(c.smtp, {
      from: c.from, to: to.replace(/^em:/, ''), subject, text,
      ...(meta?.inReplyTo ? { inReplyTo: meta.inReplyTo, references: [meta.inReplyTo] } : {}),
    });
    return { id: r.messageId };
  }

  /** Busca e-mails novos desde o último lido. */
  async poll(ref: InstanceRef) {
    const c = this.cfgs(ref);
    const cursor = num((ref.settings ?? {}).cursor, 0);
    const mails = await mailDriver().fetchSince(c.imap, cursor);
    const own = c.imap.user.toLowerCase();
    const events: ProviderEvent[] = mails
      .filter((m) => m.fromAddress.toLowerCase() !== own)
      .map((m) => ({
        type: 'message', id: m.messageId || `uid-${m.uid}`, chat: `em:${m.fromAddress.toLowerCase()}`, fromMe: false,
        text: stripQuoted(m.text) || '(e-mail sem texto)', senderName: m.fromName, timestamp: m.date.getTime(), subject: m.subject,
      }));
    return { events, cursor: mails.reduce((x, m) => Math.max(x, m.uid), cursor) };
  }

  parseWebhook(): ProviderEvent[] {
    return [];
  }
}
