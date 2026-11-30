import { callJson, trimUrl } from './http.js';
import { ProviderError, type InstanceRef, type LinkStatus, type ProviderEvent, type WhatsAppProvider } from './types.js';

/**
 * Telegram (Bot API oficial). Cada conexão é um bot; o token do bot é a credencial da instância.
 * Em produção (HTTPS) recebe por webhook; sem HTTPS (ex.: no computador) o agendador busca as mensagens (getUpdates).
 */
export class TelegramProvider implements WhatsAppProvider {
  constructor(private readonly base = 'https://api.telegram.org') {}

  private async call<T = any>(token: string | null | undefined, method: string, body?: unknown): Promise<T> {
    if (!token) throw new ProviderError('TELEGRAM', 'token do bot não informado');
    const r = await callJson<{ ok: boolean; result: T; description?: string }>('TELEGRAM', `${trimUrl(this.base)}/bot${token}/${method}`, {
      method: body === undefined ? 'GET' : 'POST',
      body,
    });
    if (!r.ok) throw new ProviderError('TELEGRAM', r.description || 'erro do Telegram');
    return r.result;
  }

  /** Confere o token e liga o recebimento (webhook se houver HTTPS; senão, modo de busca). */
  async createInstance(_key: string, webhookUrl: string, opts: Record<string, unknown> = {}) {
    const token = typeof opts.token === 'string' ? opts.token : undefined;
    const me = await this.call<{ username: string }>(token, 'getMe');
    const https = webhookUrl.startsWith('https://');
    if (https) await this.call(token, 'setWebhook', { url: webhookUrl, allowed_updates: ['message'] });
    else await this.call(token, 'deleteWebhook', {});
    return { secret: token, status: 'CONNECTED' as LinkStatus, phone: `@${me.username}`, settings: { mode: https ? 'webhook' : 'polling', cursor: 0 } };
  }

  async connect(ref: InstanceRef) {
    return this.status(ref);
  }

  async status(ref: InstanceRef): Promise<{ status: LinkStatus; phone?: string }> {
    try {
      const me = await this.call<{ username: string }>(ref.secret, 'getMe');
      return { status: 'CONNECTED', phone: `@${me.username}` };
    } catch {
      return { status: 'DISCONNECTED' };
    }
  }

  async logout(ref: InstanceRef) {
    await this.call(ref.secret, 'deleteWebhook', {}).catch(() => {});
  }

  async remove(ref: InstanceRef) {
    await this.logout(ref);
  }

  async sendText(ref: InstanceRef, to: string, text: string) {
    const chatId = to.replace(/^tg:/, '');
    const m = await this.call<{ message_id: number }>(ref.secret, 'sendMessage', { chat_id: chatId, text });
    return { id: `${chatId}_${m.message_id}` };
  }

  /** Busca mensagens novas (modo sem webhook). */
  async poll(ref: InstanceRef, cursor: number) {
    const updates = await this.call<any[]>(ref.secret, 'getUpdates', { offset: cursor + 1, timeout: 0, allowed_updates: ['message'] });
    const next = updates.reduce((m, u) => Math.max(m, Number(u.update_id) || 0), cursor);
    return { events: updates.flatMap((u) => this.parseWebhook(u)), cursor: next };
  }

  parseWebhook(body: unknown): ProviderEvent[] {
    const m = (body as any)?.message;
    if (!m?.chat?.id) return [];
    const from = m.from ?? {};
    const name = [from.first_name, from.last_name].filter(Boolean).join(' ') || from.username || undefined;
    const text = m.text ?? m.caption ?? (m.photo ? '[foto]' : m.document ? '[arquivo]' : m.voice ? '[áudio]' : m.sticker ? '[figurinha]' : undefined);
    return [{ type: 'message', id: `${m.chat.id}_${m.message_id}`, chat: `tg:${m.chat.id}`, fromMe: false, text, senderName: name, timestamp: (Number(m.date) || 0) * 1000 }];
  }
}
