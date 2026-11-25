import { callJson, trimUrl } from './http.js';
import {
  phoneFromJid,
  ProviderError,
  type InstanceRef,
  type LinkStatus,
  type ProviderEvent,
  type ProviderSettings,
  type WhatsAppProvider,
} from './types.js';

const stateMap: Record<string, LinkStatus> = { open: 'CONNECTED', connecting: 'CONNECTING', close: 'DISCONNECTED' };

/**
 * Motor Evolution API v2 (licença Apache-2.0).
 * Cada conexão do Whabixx é uma "instance" da Evolution.
 */
export class EvolutionProvider implements WhatsAppProvider {
  private base: string;
  constructor(private settings: ProviderSettings) {
    this.base = trimUrl(settings.url);
  }

  private call<T>(path: string, method = 'GET', body?: unknown) {
    return callJson<T>('EVOLUTION', this.base + path, { method, body, headers: { apikey: this.settings.token } });
  }
  private name(ref: InstanceRef) {
    return encodeURIComponent(ref.key);
  }

  async createInstance(key: string, webhookUrl: string) {
    const res = await this.call<{ hash?: string | { apikey?: string } }>('/instance/create', 'POST', {
      instanceName: key,
      integration: 'WHATSAPP-BAILEYS',
      qrcode: false,
      webhook: {
        url: webhookUrl,
        byEvents: false,
        base64: false,
        events: ['QRCODE_UPDATED', 'CONNECTION_UPDATE', 'MESSAGES_UPSERT'],
      },
    });
    const hash = typeof res.hash === 'string' ? res.hash : res.hash?.apikey;
    return { secret: hash };
  }

  async connect(ref: InstanceRef) {
    const r = await this.call<{ base64?: string; instance?: { state?: string } }>(`/instance/connect/${this.name(ref)}`);
    if (r.instance?.state === 'open') return { status: 'CONNECTED' as LinkStatus };
    return { status: 'CONNECTING' as LinkStatus, ...(r.base64 ? { qr: r.base64 } : {}) };
  }

  async status(ref: InstanceRef) {
    const r = await this.call<{ instance?: { state?: string } }>(`/instance/connectionState/${this.name(ref)}`);
    const status = stateMap[r.instance?.state ?? 'close'] ?? 'DISCONNECTED';
    if (status !== 'CONNECTED') return { status };
    const list = await this.call<{ ownerJid?: string | null }[]>(`/instance/fetchInstances?instanceName=${this.name(ref)}`);
    return { status, phone: phoneFromJid(list?.[0]?.ownerJid) };
  }

  async logout(ref: InstanceRef) {
    try {
      await this.call(`/instance/logout/${this.name(ref)}`, 'DELETE');
    } catch (e) {
      // Já desconectada / inexistente: nada a fazer.
      if (!(e instanceof ProviderError && (e.status === 400 || e.status === 404))) throw e;
    }
  }

  async remove(ref: InstanceRef) {
    try {
      await this.call(`/instance/delete/${this.name(ref)}`, 'DELETE');
    } catch (e) {
      if (!(e instanceof ProviderError && e.status === 404)) throw e;
    }
  }

  async sendText(ref: InstanceRef, to: string, text: string) {
    const r = await this.call<{ key?: { id?: string } }>(`/message/sendText/${this.name(ref)}`, 'POST', { number: to, text });
    return { id: r.key?.id };
  }

  parseWebhook(body: unknown): ProviderEvent[] {
    if (!body || typeof body !== 'object') return [];
    const b = body as Record<string, any>;
    const event = String(b.event ?? '').toLowerCase().replace(/_/g, '.');
    const d = b.data ?? {};
    if (event === 'qrcode.updated') return d.qrcode?.base64 ? [{ type: 'qr', qr: d.qrcode.base64 }] : [];
    if (event === 'connection.update') {
      const status = stateMap[d.state];
      if (!status) return [];
      const phone = status === 'CONNECTED' ? phoneFromJid(d.wuid) : undefined;
      return [{ type: 'status', status, ...(phone ? { phone } : {}) }];
    }
    if (event === 'messages.upsert') {
      const items: any[] = Array.isArray(d) ? d : [d];
      return items
        .filter((m) => m?.key?.id && m?.key?.remoteJid)
        .map((m) => ({
          type: 'message' as const,
          id: String(m.key.id),
          chat: String(m.key.remoteJid),
          fromMe: !!m.key.fromMe,
          text: m.message?.conversation ?? m.message?.extendedTextMessage?.text ?? m.message?.imageMessage?.caption ?? undefined,
          senderName: m.pushName || undefined,
          timestamp: m.messageTimestamp ? Number(m.messageTimestamp) * 1000 : Date.now(),
        }));
    }
    return [];
  }
}
