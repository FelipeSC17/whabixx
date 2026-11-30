import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { bearer, makeApp, resetDb } from './helpers.js';
import { fakeTelegram, fakeWuzapi, type FakeServer } from './fakes.js';
import { scenario } from './scenario.js';
import { prisma } from '../src/db.js';
import { runTelegramPolling } from '../src/services/channels.js';

const TOKEN = '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ012345';
let app: FastifyInstance;
let tg: FakeServer;
let wuz: FakeServer;
beforeAll(async () => {
  tg = await fakeTelegram(TOKEN);
  app = await makeApp({ PUBLIC_API_URL: 'http://api.test', TELEGRAM_API_URL: tg.url });
});
afterAll(async () => { await app.close(); await tg.close(); });
beforeEach(async () => {
  await resetDb();
  for (const k of Object.keys(tg.state)) delete tg.state[k];
  tg.calls.length = 0;
  wuz = await fakeWuzapi('ADM');
});
afterEach(async () => { await wuz.close(); });

async function setup() {
  const sc = await scenario(app, wuz);
  await prisma.plan.update({ where: { id: sc.s.plan.id }, data: { maxConnections: 10 } });
  return sc;
}

describe('Telegram', () => {
  it('cria com o token, recebe por busca (sem HTTPS), responde e vira atendimento', async () => {
    const { adm, agent } = await setup();
    expect((await app.inject({ method: 'POST', url: '/connections', headers: bearer(adm.token), payload: { name: 'Bot', provider: 'TELEGRAM' } })).json().code).toBe('BOT_TOKEN_REQUIRED');
    const r = await app.inject({ method: 'POST', url: '/connections', headers: bearer(adm.token), payload: { name: 'Bot da padaria', provider: 'TELEGRAM', botToken: TOKEN } });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ status: 'CONNECTED', phone: '@padaria_bot', settings: { mode: 'polling' } });
    expect(JSON.stringify(r.json())).not.toContain(TOKEN);

    tg.state.updates = [{ update_id: 7, message: { message_id: 55, date: Math.floor(Date.now() / 1000), chat: { id: 987654 }, from: { first_name: 'Lia', last_name: 'Prado' }, text: 'Tem pão de queijo?' } }];
    await runTelegramPolling(app);
    await runTelegramPolling(app); // de novo: não duplica
    const t = await prisma.ticket.findFirstOrThrow({ include: { contact: true, messages: true } });
    expect(t.contact).toMatchObject({ number: 'tg:987654', name: 'Lia Prado' });
    expect(t.messages).toHaveLength(1);
    expect((await prisma.connection.findFirstOrThrow({ where: { provider: 'TELEGRAM' } })).settings).toMatchObject({ cursor: 7 });

    const send = await app.inject({ method: 'POST', url: `/tickets/${t.id}/messages`, headers: bearer(agent.token), payload: { body: 'Tem sim!' } });
    expect(send.statusCode).toBe(201);
    expect(tg.state.sent).toEqual([{ chat_id: '987654', text: 'Tem sim!' }]);
  });

  it('com HTTPS usa webhook e recebe pelo endereço com segredo', async () => {
    const httpsApp = await makeApp({ PUBLIC_API_URL: 'https://api.whabixx.test', TELEGRAM_API_URL: tg.url });
    try {
      const { adm, s } = await scenario(httpsApp, wuz);
      await prisma.plan.update({ where: { id: s.plan.id }, data: { maxConnections: 10 } });
      const c = (await httpsApp.inject({ method: 'POST', url: '/connections', headers: bearer(adm.token), payload: { name: 'Bot', provider: 'TELEGRAM', botToken: TOKEN } })).json();
      expect(c.settings.mode).toBe('webhook');
      expect(tg.state.webhook).toMatch(/^https:\/\/api\.whabixx\.test\/webhooks\/TELEGRAM\/\d+\/[a-f0-9]+$/);
      const res = await httpsApp.inject({ method: 'POST', url: new URL(tg.state.webhook).pathname, payload: { update_id: 1, message: { message_id: 1, date: 1, chat: { id: 42 }, from: { first_name: 'Ana' }, text: 'Oi' } } });
      expect(res.statusCode).toBe(200);
      expect(await prisma.contact.count({ where: { number: 'tg:42' } })).toBe(1);
    } finally {
      await httpsApp.close();
    }
  });
});

describe('chat do site', () => {
  it('visitante abre a conversa, atendente responde e o visitante recebe', async () => {
    const { adm, agent } = await setup();
    const c = (await app.inject({ method: 'POST', url: '/connections', headers: bearer(adm.token), payload: { name: 'Site', provider: 'WEBCHAT' } })).json();
    expect(c).toMatchObject({ status: 'CONNECTED', widgetKey: expect.any(String), settings: { title: 'Fale com a gente' } });
    await app.inject({ method: 'PUT', url: `/connections/${c.id}`, headers: bearer(adm.token), payload: { settings: { title: 'Padaria online', color: '#123456' } } });

    const js = await app.inject({ method: 'GET', url: `/webchat.js?key=${c.widgetKey}` });
    expect(js.headers['content-type']).toContain('javascript');
    expect(js.body).toContain('#123456');
    expect(js.body).toContain(`/#/webchat/${c.widgetKey}`);
    expect((await app.inject({ method: 'GET', url: `/public/webchat/${c.widgetKey}/config` })).json()).toMatchObject({ title: 'Padaria online', company: 'Acme' });

    const { visitorId } = (await app.inject({ method: 'POST', url: `/public/webchat/${c.widgetKey}/session`, payload: { name: 'Rafa', phone: '(11) 98888-7777' } })).json();
    expect(visitorId).toMatch(/^[a-f0-9]{32}$/);
    expect((await app.inject({ method: 'POST', url: `/public/webchat/${c.widgetKey}/messages`, payload: { visitorId, text: 'Vocês entregam?' } })).statusCode).toBe(201);
    const t = await prisma.ticket.findFirstOrThrow({ include: { contact: true } });
    expect(t.contact).toMatchObject({ number: `web:${visitorId}`, name: 'Rafa' });
    expect(t.contact.notes).toContain('11988887777');

    await app.inject({ method: 'POST', url: `/tickets/${t.id}/messages`, headers: bearer(agent.token), payload: { body: 'Entregamos sim!' } });
    const msgs = (await app.inject({ method: 'GET', url: `/public/webchat/${c.widgetKey}/messages?visitorId=${visitorId}` })).json();
    expect(msgs.map((m: { body: string; fromMe: boolean }) => [m.fromMe, m.body])).toEqual([[false, 'Vocês entregam?'], [true, 'Entregamos sim!']]);
    const after = (await app.inject({ method: 'GET', url: `/public/webchat/${c.widgetKey}/messages?visitorId=${visitorId}&afterId=${msgs[0].id}` })).json();
    expect(after).toHaveLength(1);
    // Sessão inventada não lê nada
    expect((await app.inject({ method: 'GET', url: `/public/webchat/${c.widgetKey}/messages?visitorId=${'0'.repeat(32)}` })).statusCode).toBe(404);
  });
});

describe('API de mensagens', () => {
  it('chave criada uma vez, envia mensagem e cadastra contato; revogada para de funcionar', async () => {
    const { adm, agent } = await setup();
    expect((await app.inject({ method: 'POST', url: '/api-tokens', headers: bearer(agent.token), payload: { name: 'ERP' } })).statusCode).toBe(403);
    const created = (await app.inject({ method: 'POST', url: '/api-tokens', headers: bearer(adm.token), payload: { name: 'ERP' } })).json();
    expect(created.token).toMatch(/^wbx_/);
    const list = (await app.inject({ method: 'GET', url: '/api-tokens', headers: bearer(adm.token) })).json();
    expect(JSON.stringify(list)).not.toContain(created.token);
    const api = { authorization: `Bearer ${created.token}` };

    expect((await app.inject({ method: 'POST', url: '/v1/messages', payload: { number: '11912345678', body: 'x' } })).statusCode).toBe(401);
    const m = await app.inject({ method: 'POST', url: '/v1/messages', headers: api, payload: { number: '(11) 91234-5678', body: 'Seu pedido saiu para entrega!', name: 'Rita' } });
    expect(m.statusCode).toBe(201);
    expect(wuz.calls.filter((c) => c.path === '/chat/send/text').map((c) => c.body)).toEqual([expect.objectContaining({ Phone: '5511912345678', Body: 'Seu pedido saiu para entrega!' })]);

    const c = await app.inject({ method: 'POST', url: '/v1/contacts', headers: api, payload: { name: 'João', number: '21988887766', tags: ['Cliente VIP'] } });
    expect(c.json()).toMatchObject({ number: '5521988887766', tags: [{ name: 'Cliente VIP' }] });
    expect((await app.inject({ method: 'GET', url: '/v1/contacts?number=21988887766', headers: api })).json()).toHaveLength(1);

    await app.inject({ method: 'DELETE', url: `/api-tokens/${created.id}`, headers: bearer(adm.token) });
    expect((await app.inject({ method: 'GET', url: '/v1/connections', headers: api })).statusCode).toBe(401);
  });
});

describe('links rastreáveis e formulários', () => {
  it('conta cliques e redireciona com UTM', async () => {
    const { adm } = await setup();
    const l = (await app.inject({ method: 'POST', url: '/tracking-links', headers: bearer(adm.token), payload: { slug: 'promo-natal', name: 'Instagram Natal', destination: 'https://padaria.test/cardapio', utmSource: 'instagram', utmCampaign: 'natal' } })).json();
    expect((await app.inject({ method: 'POST', url: '/tracking-links', headers: bearer(adm.token), payload: { slug: 'x-bad', name: 'X', destination: 'javascript:alert(1)' } })).statusCode).toBe(400);
    const go = await app.inject({ method: 'GET', url: '/t/promo-natal', headers: { referer: 'https://l.instagram.com/abc', 'user-agent': 'Mozilla iPhone' } });
    expect(go.statusCode).toBe(302);
    expect(go.headers.location).toBe('https://padaria.test/cardapio?utm_source=instagram&utm_campaign=natal');
    await app.inject({ method: 'GET', url: '/t/promo-natal' });
    const st = (await app.inject({ method: 'GET', url: `/tracking-links/${l.id}/stats?days=7`, headers: bearer(adm.token) })).json();
    expect(st.total).toBe(2);
    expect(st.byReferer).toEqual(expect.arrayContaining([{ nome: 'l.instagram.com', total: 1 }, { nome: 'Acesso direto', total: 1 }]));
    expect(st.byDevice).toEqual(expect.arrayContaining([{ nome: 'celular', total: 1 }]));
    expect((await app.inject({ method: 'GET', url: '/tracking-links', headers: bearer(adm.token) })).json()[0]).toMatchObject({ clicks: 2, clicks7d: 2 });
  });

  it('formulário público valida, cria lead, contato com etiqueta e cartão no funil', async () => {
    const { adm, s } = await setup();
    const tag = await prisma.tag.create({ data: { tenantId: s.acme.id, name: 'Lead site' } });
    const fields = [
      { key: 'nome', label: 'Seu nome', type: 'text', required: true },
      { key: 'whatsapp', label: 'WhatsApp', type: 'phone', required: true },
      { key: 'interesse', label: 'Interesse', type: 'select', options: ['Bolo', 'Salgados'] },
    ];
    const f = await app.inject({ method: 'POST', url: '/lead-forms', headers: bearer(adm.token), payload: { slug: 'orcamento', title: 'Orçamento de festa', fields, tagIds: [tag.id], createDeal: true } });
    expect(f.statusCode).toBe(201);
    expect((await app.inject({ method: 'GET', url: '/public/forms/orcamento' })).json()).toMatchObject({ title: 'Orçamento de festa', company: 'Acme' });

    const bad = await app.inject({ method: 'POST', url: '/public/forms/orcamento', payload: { values: { nome: '', whatsapp: '123', interesse: 'Pizza' } } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().message).toContain('Preencha "Seu nome"');

    const ok = await app.inject({ method: 'POST', url: '/public/forms/orcamento', payload: { values: { nome: 'Carla Dias', whatsapp: '(31) 97777-6666', interesse: 'Bolo' }, source: 'instagram' } });
    expect(ok.statusCode).toBe(201);
    const contact = await prisma.contact.findFirstOrThrow({ where: { number: '5531977776666' }, include: { tags: true } });
    expect(contact.name).toBe('Carla Dias');
    expect(contact.tags.map((t) => t.name)).toEqual(['Lead site']);
    expect(await prisma.deal.findFirstOrThrow()).toMatchObject({ title: 'Orçamento de festa: Carla Dias', contactId: contact.id });
    const leads = (await app.inject({ method: 'GET', url: '/leads', headers: bearer(adm.token) })).json();
    expect(leads[0]).toMatchObject({ data: { nome: 'Carla Dias', whatsapp: '5531977776666', interesse: 'Bolo' }, source: 'instagram' });
  });
});
