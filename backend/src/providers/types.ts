// Contrato comum a todos os motores de WhatsApp. Cada conexão escolhe um motor.

export type ProviderName = 'WUZAPI' | 'EVOLUTION' | 'TELEGRAM' | 'WEBCHAT' | 'WHATSAPP_CLOUD' | 'INSTAGRAM' | 'MESSENGER' | 'EMAIL';
/** Motores de WhatsApp configurados pela plataforma (Painel SaaS → Motores). */
export type EngineName = 'WUZAPI' | 'EVOLUTION';

/** Endereço e credencial de administrador do motor (configurados no Painel SaaS). */
export interface ProviderSettings {
  url: string;
  token: string;
}

/** Referência de uma instância dentro do motor. `secret` é a credencial própria da instância. */
export interface InstanceRef {
  key: string;
  secret?: string | null;
  /** Ajustes da conexão (ex.: IDs da Meta). */
  settings?: Record<string, unknown>;
}

export type LinkStatus = 'CONNECTED' | 'CONNECTING' | 'DISCONNECTED';

export type ProviderEvent =
  | { type: 'qr'; qr: string }
  | { type: 'status'; status: LinkStatus; phone?: string }
  | {
      type: 'message';
      id: string;
      chat: string;
      fromMe: boolean;
      text?: string;
      senderName?: string;
      timestamp: number;
      /** E-mail: assunto da mensagem. */
      subject?: string;
    };

export interface WhatsAppProvider {
  /** Cria a instância no motor apontando o webhook. Devolve a credencial da instância (se houver). */
  createInstance(
    key: string,
    webhookUrl: string,
    opts?: Record<string, unknown>,
  ): Promise<{ secret?: string; status?: LinkStatus; phone?: string; settings?: Record<string, unknown> }>;
  /** Inicia a sessão e tenta obter o QR Code. */
  connect(ref: InstanceRef): Promise<{ status: LinkStatus; qr?: string }>;
  status(ref: InstanceRef): Promise<{ status: LinkStatus; phone?: string }>;
  logout(ref: InstanceRef): Promise<void>;
  remove(ref: InstanceRef): Promise<void>;
  sendText(ref: InstanceRef, to: string, text: string, meta?: { subject?: string | null; inReplyTo?: string | null }): Promise<{ id?: string }>;
  /** Converte o corpo do webhook do motor em eventos padronizados. */
  parseWebhook(body: unknown): ProviderEvent[];
}

export class ProviderError extends Error {
  constructor(
    public readonly provider: ProviderName,
    message: string,
    public readonly status?: number,
  ) {
    super(`[${provider}] ${message}`);
  }
}

/** Extrai o número de um JID do WhatsApp ("5511999999999:12@s.whatsapp.net" -> "5511999999999"). */
export const phoneFromJid = (jid?: string | null) => (jid ? jid.split('@')[0].split(':')[0] : undefined) || undefined;
