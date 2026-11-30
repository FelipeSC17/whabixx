import { callJson, trimUrl } from './http.js';
import { ProviderError, type InstanceRef, type LinkStatus, type ProviderEvent, type ProviderName, type WhatsAppProvider } from './types.js';

export type MetaKind = 'WHATSAPP_CLOUD' | 'INSTAGRAM' | 'MESSENGER';
export const GRAPH_VERSION = 'v21.0';

/** Endereço do contato de cada canal da Meta (o WhatsApp Oficial usa o próprio número). */
export const metaPrefix: Record<'INSTAGRAM' | 'MESSENGER', string> = { INSTAGRAM: 'ig:', MESSENGER: 'fb:' };

type S = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/**
 * Canais oficiais da Meta pela Graph API.
 * - WhatsApp Oficial: número (phone_number_id) de uma conta WhatsApp Business (waba_id) + token de acesso.
 * - Messenger: página do Facebook (page_id) + token da página.
 * - Instagram: conta profissional (ig_account_id) ligada a uma página + token da página.
 */
export class MetaProvider implements WhatsAppProvider {
  constructor(
    private readonly kind: MetaKind,
    private readonly base = 'https://graph.facebook.com',
  ) {}

  private url(path: string) {
    return `${trimUrl(this.base)}/${GRAPH_VERSION}${path}`;
  }

  private async graph<T = any>(token: string | null | undefined, path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    if (!token) throw new ProviderError(this.kind as ProviderName, 'token de acesso não informado');
    try {
      return await callJson<T>(this.kind as ProviderName, this.url(path), { method: init.method ?? (init.body ? 'POST' : 'GET'), body: init.body, headers: { authorization: `Bearer ${token}` } });
    } catch (e) {
      throw this.friendly(e);
    }
  }

  /** Traduz os erros mais comuns da Meta. */
  private friendly(e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/131047|re-engagement|24 hours|24-hour/i.test(msg)) {
      return new ProviderError(this.kind as ProviderName, 'Passaram 24 horas desde a última mensagem do cliente. No WhatsApp Oficial, é preciso enviar um modelo (template) aprovado.');
    }
    if (/OAuthException|access token|190/i.test(msg)) return new ProviderError(this.kind as ProviderName, 'Token da Meta inválido ou expirado. Gere um novo token e atualize a conexão.');
    return e instanceof ProviderError ? e : new ProviderError(this.kind as ProviderName, msg);
  }

  /** Confere as credenciais na Meta e devolve o que mostrar na conexão. */
  async createInstance(_key: string, _webhook: string, opts: S = {}) {
    const token = str(opts.token);
    if (this.kind === 'WHATSAPP_CLOUD') {
      const phoneNumberId = str(opts.phoneNumberId);
      const wabaId = str(opts.wabaId);
      if (!phoneNumberId || !wabaId) throw new ProviderError('WHATSAPP_CLOUD', 'informe o ID do número e o ID da conta do WhatsApp Business');
      const n = await this.graph<{ display_phone_number?: string; verified_name?: string }>(token, `/${phoneNumberId}?fields=display_phone_number,verified_name`);
      // Liga os avisos da conta para o aplicativo (melhor esforço).
      await this.graph(token, `/${wabaId}/subscribed_apps`, { method: 'POST', body: {} }).catch(() => {});
      return { secret: token, status: 'CONNECTED' as LinkStatus, phone: (n.display_phone_number ?? '').replace(/\D/g, '') || undefined, settings: { phoneNumberId, wabaId, verifiedName: n.verified_name ?? null } };
    }
    const pageId = str(opts.pageId);
    if (!pageId) throw new ProviderError(this.kind as ProviderName, 'informe o ID da página do Facebook');
    const page = await this.graph<{ name?: string; instagram_business_account?: { id: string; username?: string } }>(token, `/${pageId}?fields=name,instagram_business_account{id,username}`);
    await this.graph(token, `/${pageId}/subscribed_apps?subscribed_fields=messages`, { method: 'POST', body: {} }).catch(() => {});
    if (this.kind === 'INSTAGRAM') {
      const ig = page.instagram_business_account;
      if (!ig?.id) throw new ProviderError('INSTAGRAM', 'esta página não tem uma conta profissional do Instagram ligada');
      return { secret: token, status: 'CONNECTED' as LinkStatus, phone: ig.username ? `@${ig.username}` : undefined, settings: { pageId, igAccountId: ig.id, pageName: page.name ?? null } };
    }
    return { secret: token, status: 'CONNECTED' as LinkStatus, phone: page.name ? `@${page.name}` : undefined, settings: { pageId, pageName: page.name ?? null } };
  }

  async connect(ref: InstanceRef) {
    return this.status(ref);
  }

  async status(ref: InstanceRef): Promise<{ status: LinkStatus; phone?: string }> {
    const s = ref.settings ?? {};
    const id = this.kind === 'WHATSAPP_CLOUD' ? str(s.phoneNumberId) : str(s.pageId);
    try {
      await this.graph(ref.secret, `/${id}?fields=id`);
      return { status: 'CONNECTED' };
    } catch {
      return { status: 'DISCONNECTED' };
    }
  }

  async logout() {}
  async remove() {}

  async sendText(ref: InstanceRef, to: string, text: string) {
    const s = ref.settings ?? {};
    if (this.kind === 'WHATSAPP_CLOUD') {
      const r = await this.graph<{ messages?: { id: string }[] }>(ref.secret, `/${str(s.phoneNumberId)}/messages`, {
        body: { messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: true, body: text } },
      });
      return { id: r.messages?.[0]?.id };
    }
    const recipient = to.replace(/^(ig|fb):/, '');
    const r = await this.graph<{ message_id?: string }>(ref.secret, `/${str(s.pageId)}/messages`, {
      body: { recipient: { id: recipient }, messaging_type: 'RESPONSE', message: { text } },
    });
    return { id: r.message_id };
  }

  /** WhatsApp Oficial: envia um modelo aprovado, com as variáveis do corpo ({{1}}, {{2}}...). */
  async sendTemplate(ref: InstanceRef, to: string, name: string, language: string, params: string[]) {
    const s = ref.settings ?? {};
    const r = await this.graph<{ messages?: { id: string }[] }>(ref.secret, `/${str(s.phoneNumberId)}/messages`, {
      body: {
        messaging_product: 'whatsapp', to, type: 'template',
        template: { name, language: { code: language }, ...(params.length ? { components: [{ type: 'body', parameters: params.map((t) => ({ type: 'text', text: t })) }] } : {}) },
      },
    });
    return { id: r.messages?.[0]?.id };
  }

  async listTemplates(ref: InstanceRef) {
    const s = ref.settings ?? {};
    const r = await this.graph<{ data: { id: string; name: string; language: string; status: string; category: string; components: unknown[] }[] }>(
      ref.secret,
      `/${str(s.wabaId)}/message_templates?fields=id,name,language,status,category,components&limit=250`,
    );
    return r.data ?? [];
  }

  async createTemplate(ref: InstanceRef, t: { name: string; language: string; category: string; body: string; examples: string[]; footer?: string }) {
    const s = ref.settings ?? {};
    const components: unknown[] = [{ type: 'BODY', text: t.body, ...(t.examples.length ? { example: { body_text: [t.examples] } } : {}) }];
    if (t.footer) components.push({ type: 'FOOTER', text: t.footer });
    return this.graph<{ id: string; status: string; category: string }>(ref.secret, `/${str(s.wabaId)}/message_templates`, {
      body: { name: t.name, language: t.language, category: t.category, components },
    });
  }

  async deleteTemplate(ref: InstanceRef, name: string) {
    const s = ref.settings ?? {};
    await this.graph(ref.secret, `/${str(s.wabaId)}/message_templates?name=${encodeURIComponent(name)}`, { method: 'DELETE' });
  }

  /** Nome do perfil de quem mandou mensagem no Instagram/Messenger (melhor esforço). */
  async profileName(ref: InstanceRef, userId: string) {
    const fields = this.kind === 'INSTAGRAM' ? 'name,username' : 'first_name,last_name';
    const p = await this.graph<{ name?: string; username?: string; first_name?: string; last_name?: string }>(ref.secret, `/${userId}?fields=${fields}`).catch(() => null);
    if (!p) return undefined;
    return p.name || (p.username ? `@${p.username}` : [p.first_name, p.last_name].filter(Boolean).join(' ')) || undefined;
  }

  /** O webhook da Meta é um só para a plataforma; a separação por conexão fica em services/meta.ts. */
  parseWebhook(): ProviderEvent[] {
    return [];
  }
}
