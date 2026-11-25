import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { bearer, makeApp, resetDb } from './helpers.js';
import { fakeWuzapi, type FakeServer } from './fakes.js';
import { scenario, wuzMsg } from './scenario.js';
import { prisma } from '../src/db.js';
import type { SuggestInput } from '../src/services/ai.js';

let app: FastifyInstance;
let wuz: FakeServer;
let lastInput: SuggestInput | null = null;
beforeAll(async () => {
  app = await makeApp({ PUBLIC_API_URL: 'http://api.test' });
  // IA simulada: não chama a API real nos testes.
  app.aiFactory = async () => ({
    suggestReply: async (input) => {
      lastInput = input;
      return 'Nosso horário é de 9h às 18h. 😊';
    },
  });
});
afterAll(async () => { await app.close(); });
beforeEach(async () => { await resetDb(); lastInput = null; wuz = await fakeWuzapi('ADM'); });
afterEach(async () => { await wuz.close(); });

describe('base de conhecimento e sugestão por IA', () => {
  it('supervisor+ cadastra artigos; atendente só lê', async () => {
    const { adm, agent } = await scenario(app, wuz);
    expect((await app.inject({ method: 'POST', url: '/knowledge', headers: bearer(agent.token), payload: { title: 'X', content: 'Y' } })).statusCode).toBe(403);
    const r = await app.inject({ method: 'POST', url: '/knowledge', headers: bearer(adm.token), payload: { title: 'Horário', content: 'Seg a sex, 9h às 18h' } });
    expect(r.statusCode).toBe(201);
    expect((await app.inject({ method: 'GET', url: '/knowledge', headers: bearer(agent.token) })).json()).toHaveLength(1);
  });

  it('sugere resposta usando artigos ativos e a conversa; desligado por padrão', async () => {
    const { adm, agent, hook } = await scenario(app, wuz);
    await app.inject({ method: 'POST', url: '/knowledge', headers: bearer(adm.token), payload: { title: 'Horário', content: 'Seg a sex, 9h às 18h' } });
    await app.inject({ method: 'POST', url: '/knowledge', headers: bearer(adm.token), payload: { title: 'Antigo', content: 'ignorar', isActive: false } });
    await hook(wuzMsg('M1', '5511999990000@s.whatsapp.net', 'Que horas vocês abrem?'));
    const t = await prisma.ticket.findFirstOrThrow();
    const off = await app.inject({ method: 'POST', url: `/tickets/${t.id}/suggest-reply`, headers: bearer(agent.token) });
    expect(off.statusCode).toBe(403);
    await app.inject({ method: 'PUT', url: '/tenant-settings', headers: bearer(adm.token), payload: { aiSuggestEnabled: true } });
    const r = await app.inject({ method: 'POST', url: `/tickets/${t.id}/suggest-reply`, headers: bearer(agent.token) });
    expect(r.statusCode).toBe(200);
    expect(r.json().suggestion).toMatch(/9h/);
    expect(lastInput!.articles.map((a) => a.title)).toEqual(['Horário']);
    expect(lastInput!.history).toEqual([{ fromMe: false, body: 'Que horas vocês abrem?' }]);
    expect(lastInput!.companyName).toBe('Acme');
  });

  it('chave da IA: só o super configura e ela nunca volta na resposta', async () => {
    const { sup, adm } = await scenario(app, wuz);
    expect((await app.inject({ method: 'PUT', url: '/system/ai', headers: bearer(adm.token), payload: { apiKey: 'sk-ant-xxxxxxxxxxxx' } })).statusCode).toBe(403);
    const r = await app.inject({ method: 'PUT', url: '/system/ai', headers: bearer(sup.token), payload: { apiKey: 'sk-ant-xxxxxxxxxxxx' } });
    expect(r.json()).toEqual({ configured: true });
    const row = await prisma.systemSetting.findUniqueOrThrow({ where: { key: 'ai.anthropic.apiKey' } });
    expect(row.value).not.toContain('sk-ant');
    expect((await app.inject({ method: 'GET', url: '/system/ai', headers: bearer(sup.token) })).json()).toEqual({ configured: true });
  });
});
