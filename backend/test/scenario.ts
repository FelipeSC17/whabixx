import type { FastifyInstance } from 'fastify';
import { bearer, login, seedBasics } from './helpers.js';
import type { FakeServer } from './fakes.js';
import { prisma } from '../src/db.js';

/** Empresa Acme com motor WuzAPI falso configurado, uma conexão já conectada e um atalho para o webhook. */
export async function scenario(app: FastifyInstance, wuz: FakeServer) {
  const s = await seedBasics();
  await prisma.plan.update({ where: { id: s.plan.id }, data: { maxUsers: 10 } });
  const sup = await login(app, 'super@whabixx.test');
  await app.inject({ method: 'PUT', url: '/system/providers/WUZAPI', headers: bearer(sup.token), payload: { url: wuz.url, token: 'ADM', enabled: true } });
  const adm = await login(app, 'admin@acme.test');
  const agent = await login(app, 'agente@acme.test');
  const conn = (await app.inject({ method: 'POST', url: '/connections', headers: bearer(adm.token), payload: { name: 'Vendas', provider: 'WUZAPI' } })).json();
  await prisma.connection.update({ where: { id: conn.id }, data: { status: 'CONNECTED' } });
  const { webhookSecret } = await prisma.connection.findUniqueOrThrow({ where: { id: conn.id } });
  const hook = (body: unknown) => app.inject({ method: 'POST', url: `/webhooks/WUZAPI/${conn.id}/${webhookSecret}`, payload: body });
  return { s, sup, adm, agent, conn, hook };
}

export const wuzMsg = (id: string, chat: string, text: string, fromMe = false, name = 'Maria') => ({
  type: 'Message',
  event: { Info: { ID: id, Chat: chat, IsFromMe: fromMe, PushName: name, Timestamp: new Date().toISOString() }, Message: { conversation: text } },
});
