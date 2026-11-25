import { randomBytes } from 'node:crypto';
import { callJson, sleep, trimUrl } from './http.js';
import {
  phoneFromJid,
  ProviderError,
  type InstanceRef,
  type LinkStatus,
  type ProviderEvent,
  type ProviderSettings,
  type WhatsAppProvider,
} from './types.js';

const EVENTS = ['Message', 'ReadReceipt', 'QR', 'Connected', 'Disconnected', 'LoggedOut', 'PairSuccess', 'QRTimeout'];

/** Credencial guardada por instância: token do usuário WuzAPI + id (necessário para apagar). */
interface WuzSecret {
  token: string;
  id: string;
}

/**
 * Motor WuzAPI (asternic/wuzapi, licença MIT).
 * Cada conexão do Whabixx é um "usuário" do WuzAPI com token próprio.
 */
export class WuzapiProvider implements WhatsAppProvider {
  private base: string;
  constructor(private settings: ProviderSettings, private opts: { qrWaitMs?: number } = {}) {
    this.base = trimUrl(settings.url);
  }

  private admin<T>(path: string, method = 'GET', body?: unknown) {
    return callJson<T>('WUZAPI', this.base + path, { method, body, headers: { authorization: this.settings.token } });
  }
  private user<T>(ref: InstanceRef, path: string, method = 'GET', body?: unknown) {
    return callJson<T>('WUZAPI', this.base + path, { method, body, headers: { token: this.secret(ref).token } });
  }
  private secret(ref: InstanceRef): WuzSecret {
    if (!ref.secret) throw new ProviderError('WUZAPI', 'instância sem credencial');
    return JSON.parse(ref.secret) as WuzSecret;
  }

  async createInstance(key: string, webhookUrl: string) {
    const token = randomBytes(24).toString('hex');
    const res = await this.admin<{ data: { id: string } }>('/admin/users', 'POST', {
      name: key,
      token,
      webhook: webhookUrl,
      events: EVENTS.join(','),
    });
    const secret: WuzSecret = { token, id: String(res.data.id) };
    return { secret: JSON.stringify(secret) };
  }

  async connect(ref: InstanceRef) {
    const current = await this.status(ref);
    if (current.status === 'CONNECTED') return { status: 'CONNECTED' as LinkStatus };
    // O WuzAPI só gera QR depois que a sessão foi iniciada.
    await this.user(ref, '/session/connect', 'POST', { Subscribe: EVENTS, Immediate: true });
    const deadline = Date.now() + (this.opts.qrWaitMs ?? 10000);
    while (Date.now() < deadline) {
      try {
        const q = await this.user<{ data?: { QRCode?: string } }>(ref, '/session/qr');
        if (q.data?.QRCode) return { status: 'CONNECTING' as LinkStatus, qr: q.data.QRCode };
      } catch (e) {
        if (!(e instanceof ProviderError)) throw e;
      }
      await sleep(600);
    }
    return { status: 'CONNECTING' as LinkStatus };
  }

  async status(ref: InstanceRef) {
    const s = await this.user<{ data?: { connected?: boolean; loggedIn?: boolean; jid?: string } }>(ref, '/session/status');
    const d = s.data ?? {};
    if (d.loggedIn) return { status: 'CONNECTED' as LinkStatus, phone: phoneFromJid(d.jid) };
    return { status: (d.connected ? 'CONNECTING' : 'DISCONNECTED') as LinkStatus };
  }

  async logout(ref: InstanceRef) {
    try {
      await this.user(ref, '/session/logout', 'POST');
    } catch (e) {
      // Sem sessão ativa não há o que deslogar.
      if (!(e instanceof ProviderError)) throw e;
    }
  }

  async remove(ref: InstanceRef) {
    if (!ref.secret) return;
    await this.logout(ref);
    try {
      await this.admin(`/admin/users/${encodeURIComponent(this.secret(ref).id)}`, 'DELETE');
    } catch (e) {
      if (!(e instanceof ProviderError && e.status === 404)) throw e;
    }
  }

  async sendText(ref: InstanceRef, to: string, text: string) {
    const r = await this.user<{ data?: { Id?: string } }>(ref, '/chat/send/text', 'POST', { Phone: to, Body: text });
    return { id: r.data?.Id };
  }

  parseWebhook(body: unknown): ProviderEvent[] {
    if (!body || typeof body !== 'object') return [];
    const b = body as Record<string, any>;
    // Com WEBHOOK_FORMAT=form o WuzAPI manda { jsonData: "<json>" }.
    if (typeof b.jsonData === 'string') {
      try {
        return this.parseWebhook(JSON.parse(b.jsonData));
      } catch {
        return [];
      }
    }
    const ev = b.event ?? {};
    switch (b.type) {
      case 'QR':
        return b.qrCodeBase64 ? [{ type: 'qr', qr: b.qrCodeBase64 }] : [];
      case 'Connected':
        return [{ type: 'status', status: 'CONNECTED' }];
      case 'PairSuccess':
        return [{ type: 'status', status: 'CONNECTED', phone: phoneFromJid(ev.ID) }];
      case 'LoggedOut':
      case 'Disconnected':
        return [{ type: 'status', status: 'DISCONNECTED' }];
      case 'Message': {
        const info = ev.Info ?? {};
        const m = ev.Message ?? {};
        const text = m.conversation ?? m.extendedTextMessage?.text ?? m.imageMessage?.caption ?? m.videoMessage?.caption;
        if (!info.ID || !info.Chat) return [];
        return [{
          type: 'message',
          id: String(info.ID),
          chat: String(info.Chat),
          fromMe: !!info.IsFromMe,
          text: text ?? undefined,
          senderName: info.PushName || undefined,
          timestamp: info.Timestamp ? Date.parse(info.Timestamp) : Date.now(),
        }];
      }
      default:
        return [];
    }
  }
}
