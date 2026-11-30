import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createHmac } from 'node:crypto';
import { bearer, login, makeApp, resetDb } from './helpers.js';
import { fakeMeta, fakeWuzapi, type FakeServer } from './fakes.js';
import { scenario } from './scenario.js';
import { prisma } from '../src/db.js';

const TOKEN = 'EAAG_TESTE_TOKEN_1234567890';
const APP_SECRET = 'segredo-do-app-meta-123456';
let app: FastifyInstance;
let meta: FakeServer;
let wuz: FakeServer;
beforeAll(async () => {
  meta = await fakeMeta(TOKEN);
  app = await makeApp({ PUBLIC_API_URL: 'https://api.whabixx.test', META_GRAPH_URL: meta.url });
});
afterAll(async () => { await app.close(); await meta.close(); });
beforeEach(async () => {
  await resetDb();
  for (const k of Object.keys(meta.state)) delete meta.state[k];
  wuz = await fakeWuzapi('ADM');
});
afterEach(async () => { await wuz.close(); });

async function setup() {
  const sc = await scenario(app, wuz);
  await prisma.plan.update({ where: { id: sc.s.plan.id }, data: { maxConnections: 10 } });
  const sup = await login(app, 'super@whabixx.test');
  await app.inject({ method: 'PUT', url: '/saas/meta', headers: bearer(sup.token), payload: { appSecret: APP_SECRET } });
  return { ...sc, sup };
}
const hook = (payload: unknown, secret = APP_SECRET) => {
  const raw = JSON.stringify(payload);
  const sig = `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;
  return app.inject({ method: 'POST', url: '/webhooks/meta', headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig }, payload: raw });
};
const waMessage = (from: string, text: string, id = 'wamid.IN1') => ({
  object: 'whatsapp_business_account',
  entry: [{ id: '44440', changes: [{ field: 'messages', value: { metadata: { phone_number_id: '11110' }, contacts: [{ wa_id: from, profile: { name: 'Joana Cliente' } }], messages: [{ from, id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }] } }] }],
});

describe('WhatsApp Oficial (Meta)', () => {
  it('verifica o webhook, recebe com assinatura, responde e trata a janela de 24h', async () => {
    const { adm, agent, sup } = await setup();
    const cfg = (await app.inject({ method: 'GET', url: '/saas/meta', headers: bearer(sup.token) })).json();
    expect(cfg).toMatchObject({ webhookUrl: 'https://api.whabixx.test/webhooks/meta', appSecretSet: true });
    const verify = await app.inject({ method: 'GET', url: `/webhooks/meta?hub.mode=subscribe&hub.verify_token=${cfg.verifyToken}&hub.challenge=4242` });
    expect(verify.body).toBe('4242');
    expect((await app.inject({ method: 'GET', url: '/webhooks/meta?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=1' })).statusCode).toBe(403);

    expect((await app.inject({ method: 'POST', url: '/connections', headers: bearer(adm.token), payload: { name: 'Oficial', provider: 'WHATSAPP_CLOUD', accessToken: TOKEN } })).json().code).toBe('META_IDS_REQUIRED');
    const c = await app.inject({ method: 'POST', url: '/connections', headers: bearer(adm.token), payload: { name: 'Oficial', provider: 'WHATSAPP_CLOUD', accessToken: TOKEN, phoneNumberId: '11110', wabaId: '44440' } });
    expect(c.statusCode).toBe(201);
    expect(c.json()).toMatchObject({ status: 'CONNECTED', phone: '551133334444', settings: { phoneNumberId: '11110', wabaId: '44440', verifiedName: 'Padaria Oficial' } });
    expect(JSON.stringify(c.json())).not.toContain(TOKEN);

    expect((await hook(waMessage('5511988887777', 'Oi'), 'assinatura-falsa-xxxxxxxx')).statusCode).toBe(401);
    expect((await hook(waMessage('5511988887777', 'Quero um bolo'))).statusCode).toBe(200);
    const t = await prisma.ticket.findFirstOrThrow({ include: { contact: true } });
    expect(t.contact).toMatchObject({ number: '5511988887777', name: 'Joana Cliente' });

    const r = await app.inject({ method: 'POST', url: `/tickets/${t.id}/messages`, headers: bearer(agent.token), payload: { body: 'Claro!' } });
    expect(r.statusCode).toBe(201);
    expect(meta.state.sent[0]).toMatchObject({ messaging_product: 'whatsapp', to: '5511988887777', type: 'text', text: { body: 'Claro!' } });

    meta.state.window24h = true;
    const late = await app.inject({ method: 'POST', url: `/tickets/${t.id}/messages`, headers: bearer(agent.token), payload: { body: 'Ainda quer?' } });
    expect(late.statusCode).toBe(502);
    expect(late.json().message).toContain('24 horas');
  });

  it('sincroniza, cria e envia modelos aprovados', async () => {
    const { adm, agent } = await setup();
    const conn = (await app.inject({ method: 'POST', url: '/connections', headers: bearer(adm.token), payload: { name: 'Oficial', provider: 'WHATSAPP_CLOUD', accessToken: TOKEN, phoneNumberId: '11110', wabaId: '44440' } })).json();
    expect((await app.inject({ method: 'POST', url: '/templates/sync', headers: bearer(adm.token), payload: { connectionId: conn.id } })).json()).toEqual({ synced: 1 });
    const bad = await app.inject({ method: 'POST', url: '/templates', headers: bearer(adm.token), payload: { connectionId: conn.id, name: 'aviso_retirada', category: 'UTILITY', body: 'Oi {{1}}, sua encomenda está pronta!' } });
    expect(bad.json().code).toBe('TEMPLATE_EXAMPLES');
    const created = await app.inject({ method: 'POST', url: '/templates', headers: bearer(adm.token), payload: { connectionId: conn.id, name: 'aviso_retirada', category: 'UTILITY', body: 'Oi {{1}}, sua encomenda está pronta!', examples: ['Maria'] } });
    expect(created.json()).toMatchObject({ name: 'aviso_retirada', status: 'PENDING' });

    await hook(waMessage('5511988887777', 'Oi'));
    const t = await prisma.ticket.findFirstOrThrow();
    const approved = await prisma.whatsAppTemplate.findFirstOrThrow({ where: { name: 'confirmacao_pedido' } });
    const pending = await prisma.whatsAppTemplate.findFirstOrThrow({ where: { name: 'aviso_retirada' } });
    expect((await app.inject({ method: 'POST', url: `/tickets/${t.id}/template`, headers: bearer(agent.token), payload: { templateId: pending.id, params: ['Ana'] } })).json().code).toBe('TEMPLATE_NOT_APPROVED');
    expect((await app.inject({ method: 'POST', url: `/tickets/${t.id}/template`, headers: bearer(agent.token), payload: { templateId: approved.id, params: ['Joana'] } })).json().code).toBe('TEMPLATE_PARAMS');
    const sent = await app.inject({ method: 'POST', url: `/tickets/${t.id}/template`, headers: bearer(agent.token), payload: { templateId: approved.id, params: ['Joana', '#123'] } });
    expect(sent.statusCode).toBe(201);
    expect(sent.json().body).toBe('Olá Joana, seu pedido #123 foi confirmado!');
    expect(meta.state.sent.at(-1)).toMatchObject({ type: 'template', template: { name: 'confirmacao_pedido', language: { code: 'pt_BR' }, components: [{ type: 'body', parameters: [{ type: 'text', text: 'Joana' }, { type: 'text', text: '#123' }] }] } });

    await app.inject({ method: 'DELETE', url: `/templates/${pending.id}`, headers: bearer(adm.token) });
    expect(await prisma.whatsAppTemplate.count()).toBe(1);
  });
});

describe('Messenger e Instagram', () => {
  it('recebem pela página, com nome do perfil, e respondem pela Graph API', async () => {
    const { adm, agent } = await setup();
    const fb = (await app.inject({ method: 'POST', url: '/connections', headers: bearer(adm.token), payload: { name: 'Facebook', provider: 'MESSENGER', accessToken: TOKEN, pageId: '22220' } })).json();
    expect(fb).toMatchObject({ status: 'CONNECTED', phone: '@Padaria Página' });
    const ig = (await app.inject({ method: 'POST', url: '/connections', headers: bearer(adm.token), payload: { name: 'Insta', provider: 'INSTAGRAM', accessToken: TOKEN, pageId: '22220' } })).json();
    expect(ig).toMatchObject({ phone: '@padaria.insta', settings: { igAccountId: '33330' } });

    await hook({ object: 'page', entry: [{ id: '22220', messaging: [{ sender: { id: '90010' }, recipient: { id: '22220' }, timestamp: Date.now(), message: { mid: 'm1', text: 'Vocês abrem domingo?' } }] }] });
    await hook({ object: 'instagram', entry: [{ id: '33330', messaging: [{ sender: { id: '70070' }, recipient: { id: '33330' }, timestamp: Date.now(), message: { mid: 'm2', text: 'Oi pelo insta' } }, { sender: { id: '33330' }, message: { mid: 'm3', text: 'eco', is_echo: true } }] }] });
    const contacts = await prisma.contact.findMany({ orderBy: { id: 'asc' } });
    expect(contacts.map((c) => [c.number, c.name])).toEqual([['fb:90010', 'Bia Lopes'], ['ig:70070', 'Instagram']]);
    expect(await prisma.message.count()).toBe(2);

    const t = await prisma.ticket.findFirstOrThrow({ where: { contact: { number: 'fb:90010' } } });
    await app.inject({ method: 'POST', url: `/tickets/${t.id}/messages`, headers: bearer(agent.token), payload: { body: 'Abrimos sim!' } });
    expect(meta.state.sent.at(-1)).toEqual({ recipient: { id: '90010' }, messaging_type: 'RESPONSE', message: { text: 'Abrimos sim!' } });
  });
});
