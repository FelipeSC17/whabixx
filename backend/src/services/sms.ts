import type { FastifyInstance } from 'fastify';
import { badRequest } from '../errors.js';
import { getConfig, getSecret } from './sysconfig.js';

export const SMS_KEY = 'sms.config';
export const SMS_SECRET = 'sms.secret';
export interface SmsPack { credits: number; priceCents: number }
export const smsDefaults = {
  /** none | twilio | zenvia */
  provider: 'none' as 'none' | 'twilio' | 'zenvia',
  /** Twilio: Account SID. */
  accountSid: '',
  /** Remetente: número (Twilio, com +) ou nome/ID cadastrado (Zenvia). */
  from: '',
  packs: [
    { credits: 100, priceCents: 1500 },
    { credits: 500, priceCents: 6500 },
    { credits: 1000, priceCents: 11900 },
  ] as SmsPack[],
};

// Caracteres do alfabeto padrão do SMS (GSM 03.38). Fora dele, cada SMS cabe só 70 caracteres.
const GSM = new Set(
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà^{}\\[~]|€',
);
/** Quantos SMS (créditos) a mensagem usa. */
export function smsSegments(text: string) {
  const unicode = [...text].some((ch) => !GSM.has(ch));
  const len = [...text].length;
  if (unicode) return len <= 70 ? 1 : Math.ceil(len / 67);
  return len <= 160 ? 1 : Math.ceil(len / 153);
}

export async function smsBalance(app: FastifyInstance, tenantId: number) {
  const r = await app.prisma.smsLedger.aggregate({ where: { tenantId }, _sum: { delta: true } });
  return r._sum.delta ?? 0;
}

/** Envia pelo provedor configurado no Painel SaaS. `to` com DDI (5511...). */
async function providerSend(app: FastifyInstance, to: string, body: string): Promise<{ id?: string }> {
  const cfg = await getConfig(app.prisma, SMS_KEY, smsDefaults);
  const secret = await getSecret(app.prisma, app.cipher, SMS_SECRET);
  if (cfg.provider === 'none' || !secret || !cfg.from) throw badRequest('SMS_NOT_CONFIGURED', 'O envio de SMS ainda não foi configurado pela plataforma');
  if (cfg.provider === 'twilio') {
    const base = app.config.TWILIO_API_URL ?? 'https://api.twilio.com';
    const res = await fetch(`${base}/2010-04-01/Accounts/${encodeURIComponent(cfg.accountSid)}/Messages.json`, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from(`${cfg.accountSid}:${secret}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: `+${to}`, From: cfg.from, Body: body }).toString(),
      signal: AbortSignal.timeout(15000),
    });
    const data = (await res.json().catch(() => ({}))) as { sid?: string; message?: string };
    if (!res.ok) throw new Error(`Twilio: ${data.message ?? res.statusText}`);
    return { id: data.sid };
  }
  const base = app.config.ZENVIA_API_URL ?? 'https://api.zenvia.com';
  const res = await fetch(`${base}/v2/channels/sms/messages`, {
    method: 'POST',
    headers: { 'x-api-token': secret, 'content-type': 'application/json' },
    body: JSON.stringify({ from: cfg.from, to, contents: [{ type: 'text', text: body }] }),
    signal: AbortSignal.timeout(15000),
  });
  const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
  if (!res.ok) throw new Error(`Zenvia: ${data.message ?? res.statusText}`);
  return { id: data.id };
}

/** Envia um SMS cobrando os créditos da empresa (só cobra se sair). */
export async function sendSms(app: FastifyInstance, tenantId: number, p: { to: string; body: string; userId?: number | null; contactId?: number | null }) {
  const segments = smsSegments(p.body);
  const balance = await smsBalance(app, tenantId);
  if (balance < segments) throw badRequest('SMS_NO_CREDITS', `Créditos insuficientes: a mensagem usa ${segments} e o saldo é ${balance}. Compre mais em Créditos de SMS.`);
  try {
    const r = await providerSend(app, p.to, p.body);
    const msg = await app.prisma.smsMessage.create({ data: { tenantId, to: p.to, body: p.body, segments, status: 'SENT', providerId: r.id ?? null, userId: p.userId ?? null, contactId: p.contactId ?? null } });
    await app.prisma.smsLedger.create({ data: { tenantId, delta: -segments, reason: 'send', refId: msg.id } });
    return msg;
  } catch (e) {
    if ((e as { code?: string }).code === 'SMS_NOT_CONFIGURED') throw e;
    const msg = await app.prisma.smsMessage.create({
      data: { tenantId, to: p.to, body: p.body, segments, status: 'FAILED', error: (e as Error).message.slice(0, 300), userId: p.userId ?? null, contactId: p.contactId ?? null },
    });
    return msg;
  }
}
