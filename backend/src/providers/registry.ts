import type { PrismaClient } from '@prisma/client';
import type { Cipher } from '../crypto.js';
import { badRequest } from '../errors.js';
import { EvolutionProvider } from './evolution.js';
import type { ProviderName, WhatsAppProvider } from './types.js';
import { WuzapiProvider } from './wuzapi.js';

export const PROVIDERS: ProviderName[] = ['WUZAPI', 'EVOLUTION'];
export const providerLabel: Record<ProviderName, string> = { WUZAPI: 'WuzAPI', EVOLUTION: 'Evolution API' };

const k = (p: ProviderName, f: 'url' | 'token' | 'enabled') => `provider.${p}.${f}`;

/** Lê/grava a configuração dos motores (Painel SaaS) e cria o cliente certo para cada conexão. */
export function makeProviderRegistry(prisma: PrismaClient, cipher: Cipher) {
  async function read(p: ProviderName) {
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
      return list;
    },

    async save(p: ProviderName, data: { url: string; token?: string; enabled: boolean }) {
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
      const s = await read(p);
      if (!s.enabled || !s.url || !s.token) {
        throw badRequest('PROVIDER_UNAVAILABLE', `O motor ${providerLabel[p]} não está disponível. Fale com o administrador da plataforma.`);
      }
      return p === 'WUZAPI' ? new WuzapiProvider(s) : new EvolutionProvider(s);
    },
  };
}
export type ProviderRegistry = ReturnType<typeof makeProviderRegistry>;
