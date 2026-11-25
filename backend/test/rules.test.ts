import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { bearer, login, makeApp, resetDb } from './helpers.js';
import { fakeWuzapi, type FakeServer } from './fakes.js';
import { scenario, wuzMsg } from './scenario.js';
import { prisma } from '../src/db.js';

let app: FastifyInstance;
let wuz: FakeServer;
beforeAll(async () => { app = await makeApp({ PUBLIC_API_URL: 'http://api.test' }); });
afterAll(async () => { await app.close(); });
beforeEach(async () => { await resetDb(); wuz = await fakeWuzapi('ADM'); });
afterEach(async () => { await wuz.close(); });

const sends = () => wuz.calls.filter((c) => c.path === '/chat/send/text').map((c) => c.body.Body as string);
const MARIA = '5511999990000@s.whatsapp.net';

async function setup() {
  const sc = await scenario(app, wuz);
  const fin = (await app.inject({ method: 'POST', url: '/queues', headers: bearer(sc.adm.token), payload: { name: 'Financeiro' } })).json();
  const tag = (await app.inject({ method: 'POST', url: '/tags', headers: bearer(sc.adm.token), payload: { name: 'Cobrança' } })).json();
  const rule = (payload: object) => app.inject({ method: 'POST', url: '/automation-rules', headers: bearer(sc.adm.token), payload });
  return { ...sc, fin, tag, rule };
}

describe('regras de automação', () => {
  it('palavra-chave (sem acento/maiúscula) etiqueta, manda para a fila e responde; fica no histórico', async () => {
    const { hook, fin, tag, rule, adm } = await setup();
    const r = await rule({ name: 'Boleto', keywords: ['boleto', 'segunda via'], actions: { tagIds: [tag.id], queueId: fin.id, reply: 'Já vou te ajudar com o boleto!' } });
    expect(r.statusCode).toBe(201);
    await hook(wuzMsg('M1', MARIA, 'Oi, preciso da SEGUNDA VIA do meu bolêto'));
    const t = await prisma.ticket.findFirstOrThrow({ include: { contact: { include: { tags: true } } } });
    expect(t.queueId).toBe(fin.id);
    expect(t.contact.tags.map((x) => x.name)).toEqual(['Cobrança']);
    expect(sends()).toEqual(['Já vou te ajudar com o boleto!']);
    const logs = (await app.inject({ method: 'GET', url: '/automation-logs', headers: bearer(adm.token) })).json();
    expect(logs[0]).toMatchObject({ rule: { name: 'Boleto' }, ticketId: t.id });
    expect(logs[0].summary).toMatch(/Financeiro/);
  });

  it('modo "todas": só dispara com todas as palavras', async () => {
    const { hook, rule, fin } = await setup();
    await rule({ name: 'Cancelar plano', keywords: ['cancelar', 'plano'], matchMode: 'all', actions: { queueId: fin.id } });
    await hook(wuzMsg('M1', MARIA, 'quero cancelar'));
    expect((await prisma.ticket.findFirstOrThrow()).queueId).toBeNull();
    await hook(wuzMsg('M2', MARIA, 'cancelar o plano'));
    expect((await prisma.ticket.findFirstOrThrow()).queueId).toBe(fin.id);
  });

  it('não confunde palavra dentro de outra ("pix" não dispara em "pixel")', async () => {
    const { hook, rule } = await setup();
    await rule({ name: 'Pix', keywords: ['pix'], actions: { reply: 'Chave pix: 123' } });
    await hook(wuzMsg('M1', MARIA, 'o pixel da tela queimou'));
    expect(sends()).toEqual([]);
    await hook(wuzMsg('M2', MARIA, 'qual o pix?'));
    expect(sends()).toEqual(['Chave pix: 123']);
  });

  it('ordem por prioridade e "parar aqui"', async () => {
    const { hook, rule } = await setup();
    await rule({ name: 'Geral', keywords: ['preço'], priority: 1, actions: { reply: 'geral' } });
    await rule({ name: 'Urgente', keywords: ['preço'], priority: 10, stopProcessing: true, actions: { reply: 'urgente' } });
    await hook(wuzMsg('M1', MARIA, 'qual o preço?'));
    expect(sends()).toEqual(['urgente']);
  });

  it('"só conversa nova" ignora mensagens seguintes; regra inativa não dispara', async () => {
    const { hook, rule, adm } = await setup();
    await rule({ name: 'Boas-vindas', keywords: ['oi'], onlyNewTicket: true, actions: { reply: 'Bem-vindo!' } });
    const off = (await rule({ name: 'Off', keywords: ['oi'], actions: { reply: 'não devia' } })).json();
    await app.inject({ method: 'PUT', url: `/automation-rules/${off.id}`, headers: bearer(adm.token), payload: { isActive: false } });
    await hook(wuzMsg('M1', MARIA, 'oi'));
    await hook(wuzMsg('M2', MARIA, 'oi de novo'));
    expect(sends()).toEqual(['Bem-vindo!']);
  });

  it('encerrar pela regra fecha o atendimento', async () => {
    const { hook, rule } = await setup();
    await rule({ name: 'Sair', keywords: ['sair'], actions: { reply: 'Ok, até mais!', close: true } });
    await hook(wuzMsg('M1', MARIA, 'sair'));
    expect((await prisma.ticket.findFirstOrThrow()).status).toBe('CLOSED');
  });

  it('valida: precisa de palavra-chave e ação; fila/etiqueta de outra empresa recusadas; só admin cria', async () => {
    const { rule, agent } = await setup();
    expect((await rule({ name: 'X', keywords: [], actions: { reply: 'a' } })).statusCode).toBe(400);
    expect((await rule({ name: 'X', keywords: ['a'], actions: {} })).statusCode).toBe(400);
    const other = await login(app, 'admin@outra.test');
    const q = (await app.inject({ method: 'POST', url: '/queues', headers: bearer(other.token), payload: { name: 'Q' } })).json();
    expect((await rule({ name: 'X', keywords: ['a'], actions: { queueId: q.id } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/automation-rules', headers: bearer(agent.token), payload: { name: 'X', keywords: ['a'], actions: { reply: 'a' } } })).statusCode).toBe(403);
  });

  it('conversa em atendimento humano: regra etiqueta mas não muda fila nem responde', async () => {
    const { hook, rule, agent, fin, tag } = await setup();
    await rule({ name: 'Boleto', keywords: ['boleto'], actions: { tagIds: [tag.id], queueId: fin.id, reply: 'auto' } });
    await hook(wuzMsg('M1', MARIA, 'oi'));
    const t = await prisma.ticket.findFirstOrThrow();
    await app.inject({ method: 'POST', url: `/tickets/${t.id}/accept`, headers: bearer(agent.token) });
    await hook(wuzMsg('M2', MARIA, 'e o boleto?'));
    const after = await prisma.ticket.findFirstOrThrow({ include: { contact: { include: { tags: true } } } });
    expect(after.queueId).toBeNull();
    expect(after.contact.tags).toHaveLength(1);
    expect(sends()).toEqual([]);
  });
});
