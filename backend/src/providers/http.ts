import { ProviderError, type ProviderName } from './types.js';

/** fetch com tempo-limite, JSON e erro padronizado do motor. */
export async function callJson<T = any>(
  provider: ProviderName,
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: unknown; timeoutMs?: number } = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method ?? 'GET',
      headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(init.timeoutMs ?? 15000),
    });
  } catch (e) {
    throw new ProviderError(provider, `motor indisponível (${(e as Error).message})`);
  }
  const text = await res.text();
  let data: any = text;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    /* resposta não-JSON */
  }
  if (!res.ok) {
    const msg = (data && (data.error || data.message || data.response?.message)) || text || res.statusText;
    throw new ProviderError(provider, `${res.status} ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`, res.status);
  }
  return data as T;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const trimUrl = (u: string) => u.replace(/\/+$/, '');
