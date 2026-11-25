import { afterEach, describe, expect, it } from 'vitest';
import { WuzapiProvider } from '../src/providers/wuzapi.js';
import { EvolutionProvider } from '../src/providers/evolution.js';
import { fakeEvolution, fakeWuzapi, type FakeServer } from './fakes.js';

let srv: FakeServer | undefined;
afterEach(async () => { await srv?.close(); srv = undefined; });

describe('WuzAPI', () => {
  it('cria a instância com webhook e eventos, e guarda token + id', async () => {
    srv = await fakeWuzapi();
    const p = new WuzapiProvider({ url: srv.url, token: 'ADM' });
    const { secret } = await p.createInstance('wb-1-abc', 'http://api/webhooks/WUZAPI/1/s3cr3t');
    const created = srv.calls.find((c) => c.path === '/admin/users')!;
    expect(created.body).toMatchObject({ name: 'wb-1-abc', webhook: 'http://api/webhooks/WUZAPI/1/s3cr3t' });
    expect(created.body.events).toContain('Message');
    expect(JSON.parse(secret!)).toMatchObject({ id: 'id-1', token: created.body.token });
  });

  it('connect chama /session/connect ANTES do QR (o WuzAPI oficial exige)', async () => {
    srv = await fakeWuzapi();
    const p = new WuzapiProvider({ url: srv.url, token: 'ADM' });
    const { secret } = await p.createInstance('wb-1-abc', 'http://hook');
    const res = await p.connect({ key: 'wb-1-abc', secret });
    expect(res).toEqual({ status: 'CONNECTING', qr: 'data:image/png;base64,QRWUZ' });
    const order = srv.calls.map((c) => c.path).filter((x) => x.startsWith('/session/'));
    expect(order.indexOf('/session/connect')).toBeLessThan(order.indexOf('/session/qr'));
  });

  it('status traduz loggedIn em CONNECTED com o número', async () => {
    srv = await fakeWuzapi();
    const p = new WuzapiProvider({ url: srv.url, token: 'ADM' });
    const { secret } = await p.createInstance('k', 'http://hook');
    expect((await p.status({ key: 'k', secret })).status).toBe('DISCONNECTED');
    srv.state.users[0].connected = true;
    srv.state.users[0].loggedIn = true;
    expect(await p.status({ key: 'k', secret })).toEqual({ status: 'CONNECTED', phone: '5511988887777' });
  });

  it('envia texto e remove a instância', async () => {
    srv = await fakeWuzapi();
    const p = new WuzapiProvider({ url: srv.url, token: 'ADM' });
    const { secret } = await p.createInstance('k', 'http://hook');
    expect(await p.sendText({ key: 'k', secret }, '5511999990000', 'oi')).toEqual({ id: 'MSGWUZ1' });
    expect(srv.calls.at(-1)!.body).toEqual({ Phone: '5511999990000', Body: 'oi' });
    await p.remove({ key: 'k', secret });
    expect(srv.state.users).toHaveLength(0);
  });

  it('interpreta webhooks: QR, conectado, desconectado e mensagem', () => {
    const p = new WuzapiProvider({ url: 'http://x', token: 'ADM' });
    expect(p.parseWebhook({ type: 'QR', qrCodeBase64: 'data:image/png;base64,AAA', event: 'code' })).toEqual([{ type: 'qr', qr: 'data:image/png;base64,AAA' }]);
    expect(p.parseWebhook({ type: 'Connected', event: {} })).toEqual([{ type: 'status', status: 'CONNECTED' }]);
    expect(p.parseWebhook({ type: 'PairSuccess', event: { ID: '5511988887777:3@s.whatsapp.net' } })).toEqual([{ type: 'status', status: 'CONNECTED', phone: '5511988887777' }]);
    expect(p.parseWebhook({ type: 'LoggedOut', event: {} })).toEqual([{ type: 'status', status: 'DISCONNECTED' }]);
    const msg = p.parseWebhook({
      type: 'Message',
      event: {
        Info: { ID: 'ABC', Chat: '5511999990000@s.whatsapp.net', IsFromMe: false, PushName: 'Maria', Timestamp: '2026-11-25T10:00:00Z' },
        Message: { extendedTextMessage: { text: 'Olá!' } },
      },
    });
    expect(msg).toEqual([{ type: 'message', id: 'ABC', chat: '5511999990000@s.whatsapp.net', fromMe: false, text: 'Olá!', senderName: 'Maria', timestamp: Date.parse('2026-11-25T10:00:00Z') }]);
    expect(p.parseWebhook({ type: 'ReadReceipt', event: {} })).toEqual([]);
    expect(p.parseWebhook('lixo')).toEqual([]);
  });

  it('erro claro quando o token de admin está errado', async () => {
    srv = await fakeWuzapi();
    const p = new WuzapiProvider({ url: srv.url, token: 'ERRADO' });
    await expect(p.createInstance('k', 'http://hook')).rejects.toThrow(/WUZAPI.*401/);
  });
});

describe('Evolution API', () => {
  it('cria instância com webhook (eventos de QR, conexão e mensagens) e guarda o hash', async () => {
    srv = await fakeEvolution();
    const p = new EvolutionProvider({ url: srv.url, token: 'EVOKEY' });
    const { secret } = await p.createInstance('wb-2-xyz', 'http://api/webhooks/EVOLUTION/2/s3');
    const body = srv.calls[0].body;
    expect(body).toMatchObject({ instanceName: 'wb-2-xyz', integration: 'WHATSAPP-BAILEYS', webhook: { url: 'http://api/webhooks/EVOLUTION/2/s3' } });
    expect(body.webhook.events).toEqual(expect.arrayContaining(['QRCODE_UPDATED', 'CONNECTION_UPDATE', 'MESSAGES_UPSERT']));
    expect(secret).toBe('tok-wb-2-xyz');
  });

  it('connect devolve o QR e status/telefone depois de conectado', async () => {
    srv = await fakeEvolution();
    const p = new EvolutionProvider({ url: srv.url, token: 'EVOKEY' });
    const { secret } = await p.createInstance('i1', 'http://hook');
    expect(await p.connect({ key: 'i1', secret })).toEqual({ status: 'CONNECTING', qr: 'data:image/png;base64,QREVO' });
    srv.state.instances.i1.state = 'open';
    expect(await p.connect({ key: 'i1', secret })).toEqual({ status: 'CONNECTED' });
    expect(await p.status({ key: 'i1', secret })).toEqual({ status: 'CONNECTED', phone: '5511977776666' });
  });

  it('envia texto, desloga e apaga', async () => {
    srv = await fakeEvolution();
    const p = new EvolutionProvider({ url: srv.url, token: 'EVOKEY' });
    const { secret } = await p.createInstance('i1', 'http://hook');
    expect(await p.sendText({ key: 'i1', secret }, '5511999990000', 'oi')).toEqual({ id: 'MSGEVO1' });
    expect(srv.calls.at(-1)!.body).toEqual({ number: '5511999990000', text: 'oi' });
    await p.logout({ key: 'i1', secret });
    await p.remove({ key: 'i1', secret });
    expect(srv.state.instances.i1).toBeUndefined();
  });

  it('remove não falha se a instância já não existe', async () => {
    srv = await fakeEvolution();
    const p = new EvolutionProvider({ url: srv.url, token: 'EVOKEY' });
    await expect(p.remove({ key: 'sumiu' })).resolves.toBeUndefined();
  });

  it('interpreta webhooks da Evolution', () => {
    const p = new EvolutionProvider({ url: 'http://x', token: 'k' });
    expect(p.parseWebhook({ event: 'qrcode.updated', data: { qrcode: { base64: 'data:image/png;base64,BBB' } } })).toEqual([{ type: 'qr', qr: 'data:image/png;base64,BBB' }]);
    expect(p.parseWebhook({ event: 'connection.update', data: { state: 'open', wuid: '5511977776666@s.whatsapp.net' } })).toEqual([{ type: 'status', status: 'CONNECTED', phone: '5511977776666' }]);
    expect(p.parseWebhook({ event: 'connection.update', data: { state: 'close' } })).toEqual([{ type: 'status', status: 'DISCONNECTED' }]);
    expect(p.parseWebhook({
      event: 'messages.upsert',
      data: { key: { remoteJid: '5511999990000@s.whatsapp.net', fromMe: true, id: 'X1' }, pushName: 'Eu', message: { conversation: 'tchau' }, messageTimestamp: 1795633200 },
    })).toEqual([{ type: 'message', id: 'X1', chat: '5511999990000@s.whatsapp.net', fromMe: true, text: 'tchau', senderName: 'Eu', timestamp: 1795633200000 }]);
    expect(p.parseWebhook({ event: 'presence.update', data: {} })).toEqual([]);
  });
});
