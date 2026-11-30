import { randomBytes } from 'node:crypto';
import type { LinkStatus, ProviderEvent, WhatsAppProvider } from './types.js';

/**
 * Chat do site (WebChat). Não há motor externo: o visitante conversa pela janelinha do site,
 * que busca as respostas no Whabixx. Enviar = só registrar a mensagem.
 */
export class WebchatProvider implements WhatsAppProvider {
  async createInstance() {
    return { status: 'CONNECTED' as LinkStatus };
  }
  async connect() {
    return { status: 'CONNECTED' as LinkStatus };
  }
  async status() {
    return { status: 'CONNECTED' as LinkStatus };
  }
  async logout() {}
  async remove() {}
  async sendText() {
    return { id: `wc_${randomBytes(8).toString('hex')}` };
  }
  parseWebhook(): ProviderEvent[] {
    return [];
  }
}
