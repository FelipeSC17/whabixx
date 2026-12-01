import type { PrismaClient } from '@prisma/client';
import type { Cipher } from '../crypto.js';
import { badRequest } from '../errors.js';
import { EvolutionProvider } from './evolution.js';
import type { EngineName, ProviderName, WhatsAppProvider } from './types.js';
import { TelegramProvider } from './telegram.js';
import { WebchatProvider } from './webchat.js';
import { MetaProvider } from './meta.js';
import { EmailProvider } from './email.js';
import { WuzapiProvider } from './wuzapi.js';

/** Motores de WhatsApp (precisam de servidor configurado no Painel SaaS). */
export const PROVIDERS: EngineName[] = ['WUZAPI', 'EVOLUTION'];
/** Todos os tipos de conexão: motores de WhatsApp + canais próprios. */
export const CHANNELS: ProviderName[] = ['WUZAPI', 'EVOLUTION', 'WHATSAPP_CLOUD', 'INSTAGRAM', 'MESSENGER', 'TELEGRAM', 'WEBCHAT', 'EMAIL'];
export const providerLabel: Record<ProviderName, string> = { WUZAPI: 'WuzAPI', EVOLUTION: 'Evolution API', TELEGRAM: 'Telegram', WEBCHAT: 'Chat do site', WHATSAPP_CLOUD: 'WhatsApp Oficial', INSTAGRAM: 'Instagram', MESSENGER: 'Messenger', EMAIL: 'E-mail' };

const k = (p: ProviderName, f: 'url' | 'token' | 'enabled') => `provider.${p}.${f}`;

/** Lê/grava a configuração dos motores (Painel SaaS) e cria o cliente certo para cada conexão. */
export function makeProviderRegistry(prisma: PrismaClient, cipher: Cipher, opts: { telegramApiUrl?: string; metaGraphUrl?: string } = {}) {
  async function read(p: EngineName) {
    const rows = await prisma.systemSetting.findMany({ where: { key: { startsWith: `provider.${p}.` } } });
    const get = (f: 'url' | 'token' | 'enabled') => rows.find((r) => r.key === k(p, f))?.value;
    const token = get('token');
    return { url: get('url') ?? '', token: token ? cipher.decrypt(token) : '', enabled: get('enabled') === 'true' };
  }

  return {
    /** Visão pública (sem segredo) para o Painel SaaS. */
    async describe() {
      const out: Record<string, { url: string; enabled: boolean; hasToken: boolean }> = {};
      for (const p of PROVIDERS) {
        const s = await read(p);
        out[p] = { url: s.url, enabled: s.enabled, hasToken: !!s.token };
      }
      return out;
    },

    async available() {
      const list: ProviderName[] = [];
      for (const p of PROVIDERS) {
        const s = await read(p);
        if (s.enabled && s.url && s.token) list.push(p);
      }
      // Canais próprios não dependem de servidor externo: sempre disponíveis.
      return [...list, 'WHATSAPP_CLOUD', 'INSTAGRAM', 'MESSENGER', 'TELEGRAM', 'WEBCHAT', 'EMAIL'] as ProviderName[];
    },

    async save(p: EngineName, data: { url: string; token?: string; enabled: boolean }) {
      const writes: [string, string][] = [
        [k(p, 'url'), data.url],
        [k(p, 'enabled'), String(data.enabled)],
      ];
      if (data.token) writes.push([k(p, 'token'), cipher.encrypt(data.token)]);
      await prisma.$transaction(
        writes.map(([key, value]) => prisma.systemSetting.upsert({ where: { key }, create: { key, value }, update: { value } })),
      );
    },

    /** Cliente do motor pronto para uso; erro amigável se não estiver configurado/ligado. */
    async get(p: ProviderName): Promise<WhatsAppProvider> {
      if (p === 'TELEGRAM') return new TelegramProvider(opts.telegramApiUrl);
      if (p === 'WEBCHAT') return new WebchatProvider();
      if (p === 'EMAIL') return new EmailProvider();
      if (p === 'WHATSAPP_CLOUD' || p === 'INSTAGRAM' || p === 'MESSENGER') return new MetaProvider(p, opts.metaGraphUrl);
      const s = await read(p);
      if (!s.enabled || !s.url || !s.token) {
        throw badRequest('PROVIDER_UNAVAILABLE', `O motor ${providerLabel[p]} não está disponível. Fale com o administrador da plataforma.`);
      }
      return p === 'WUZAPI' ? new WuzapiProvider(s) : new EvolutionProvider(s);
    },
  };
}
export type ProviderRegistry = ReturnType<typeof makeProviderRegistry>;
