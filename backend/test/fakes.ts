import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeServer {
  url: string;
  calls: { method: string; path: string; headers: http.IncomingHttpHeaders; body: any }[];
  state: Record<string, any>;
  close(): Promise<void>;
}

type Handler = (req: { method: string; path: string; headers: http.IncomingHttpHeaders; body: any }, state: Record<string, any>) =>
  { status?: number; body: unknown };

async function serve(handler: Handler, state: Record<string, any>): Promise<FakeServer> {
  const calls: FakeServer['calls'] = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : undefined;
      const call = { method: req.method!, path: req.url!, headers: req.headers, body };
      calls.push(call);
      const out = handler(call, state);
      res.writeHead(out.status ?? 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out.body));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, calls, state, close: () => new Promise((r) => server.close(() => r())) };
}

/** Imita o WuzAPI oficial (asternic/wuzapi): sem /session/connect, o QR responde "no session". */
export function fakeWuzapi(adminToken = 'ADM') {
  return serve((req, st) => {
    const users: any[] = (st.users ||= []);
    if (req.path.startsWith('/admin/')) {
      if (req.headers.authorization !== adminToken) return { status: 401, body: { code: 401, error: 'unauthorized' } };
      if (req.method === 'POST' && req.path === '/admin/users') {
        const u = { id: `id-${users.length + 1}`, ...req.body, connected: false, loggedIn: false };
        users.push(u);
        return { body: { code: 200, success: true, data: { id: u.id, name: u.name } } };
      }
      if (req.method === 'GET' && req.path === '/admin/users') return { body: { code: 200, success: true, data: users } };
      if (req.method === 'DELETE' && req.path.startsWith('/admin/users/')) {
        const id = req.path.split('/').pop();
        st.users = users.filter((u) => u.id !== id);
        return { body: { code: 200, success: true, data: { id } } };
      }
    }
    const user = users.find((u) => u.token === req.headers.token);
    if (!user) return { status: 401, body: { code: 401, error: 'unauthorized' } };
    if (req.path === '/session/connect') {
      user.connected = true;
      return { body: { code: 200, success: true, data: { details: 'Connected!' } } };
    }
    if (req.path === '/session/qr') {
      if (!user.connected) return { status: 500, body: { code: 500, error: 'no session', success: false } };
      return { body: { code: 200, success: true, data: { QRCode: 'data:image/png;base64,QRWUZ' } } };
    }
    if (req.path === '/session/status') {
      return { body: { code: 200, success: true, data: { connected: user.connected, loggedIn: user.loggedIn, jid: user.loggedIn ? '5511988887777:3@s.whatsapp.net' : '' } } };
    }
    if (req.path === '/session/logout') {
      user.connected = false;
      user.loggedIn = false;
      return { body: { code: 200, success: true, data: { Details: 'Logged out' } } };
    }
    if (req.path === '/chat/send/text') {
      if (st.failSend) return { status: 500, body: { code: 500, error: 'failed to send', success: false } };
      st.sent = (st.sent ?? 0) + 1;
      return { body: { code: 200, success: true, data: { Id: `MSGWUZ${st.sent}`, Details: 'Sent' } } };
    }
    return { status: 404, body: { error: 'not found' } };
  }, {});
}

/** Imita a Evolution API v2. */
export function fakeEvolution(apikey = 'EVOKEY') {
  return serve((req, st) => {
    const inst: Record<string, any> = (st.instances ||= {});
    const u = new URL(req.path, 'http://x');
    const name = u.searchParams.get('instanceName') ?? decodeURIComponent(u.pathname.split('/').pop() || '');
    const auth = req.headers.apikey;
    if (req.method === 'POST' && req.path === '/instance/create') {
      if (auth !== apikey) return { status: 401, body: { status: 401, error: 'Unauthorized' } };
      inst[req.body.instanceName] = { state: 'close', webhook: req.body.webhook, token: `tok-${req.body.instanceName}` };
      return { status: 201, body: { instance: { instanceName: req.body.instanceName, status: 'created' }, hash: inst[req.body.instanceName].token } };
    }
    const i = inst[name];
    if (!i) return { status: 404, body: { status: 404, error: 'Not Found', response: { message: [`The "${name}" instance does not exist`] } } };
    if (auth !== apikey && auth !== i.token) return { status: 401, body: { status: 401, error: 'Unauthorized' } };
    if (req.path.startsWith('/instance/connect/')) {
      if (i.state === 'open') return { body: { instance: { instanceName: name, state: 'open' } } };
      i.state = 'connecting';
      return { body: { pairingCode: null, code: '2@abc', base64: 'data:image/png;base64,QREVO', count: 1 } };
    }
    if (req.path.startsWith('/instance/connectionState/')) return { body: { instance: { instanceName: name, state: i.state } } };
    if (req.path.startsWith('/instance/fetchInstances')) return { body: [{ name, connectionStatus: i.state, ownerJid: i.state === 'open' ? '5511977776666@s.whatsapp.net' : null }] };
    if (req.path.startsWith('/instance/logout/')) {
      i.state = 'close';
      return { body: { status: 'SUCCESS', error: false, response: { message: 'Instance logged out' } } };
    }
    if (req.path.startsWith('/instance/delete/')) {
      delete inst[name];
      return { body: { status: 'SUCCESS', error: false, response: { message: 'Instance deleted' } } };
    }
    if (req.path.startsWith('/message/sendText/')) return { status: 201, body: { key: { id: 'MSGEVO1', fromMe: true }, status: 'PENDING' } };
    return { status: 404, body: { error: 'not found' } };
  }, {});
}

/** Imita a API v3 do Asaas: clientes e cobranças. */
export function fakeAsaas(apiKey = 'ASAAS_TEST_KEY') {
  return serve((req, st) => {
    if (req.headers.access_token !== apiKey) return { status: 401, body: { errors: [{ description: 'Chave inválida' }] } };
    const customers: any[] = (st.customers ||= []);
    const payments: any[] = (st.payments ||= []);
    if (req.method === 'GET' && req.path.startsWith('/customers')) {
      const ref = new URL(req.path, 'http://x').searchParams.get('externalReference');
      return { body: { data: customers.filter((c) => c.externalReference === ref) } };
    }
    if (req.method === 'POST' && req.path === '/customers') {
      const c = { id: 'cus_' + (customers.length + 1), ...req.body };
      customers.push(c);
      return { body: c };
    }
    if (req.method === 'POST' && req.path === '/payments') {
      if (st.failPayments) return { status: 400, body: { errors: [{ description: 'Cliente sem CPF' }] } };
      const p = { id: 'pay_' + (payments.length + 1), invoiceUrl: 'https://sandbox.asaas.com/i/' + (payments.length + 1), ...req.body };
      payments.push(p);
      return { body: p };
    }
    if (req.method === 'DELETE' && req.path.startsWith('/payments/')) return { body: { deleted: true } };
    return { status: 404, body: { errors: [{ description: 'não encontrado' }] } };
  }, {});
}

/** Imita a Bot API do Telegram (getMe, webhook, sendMessage, getUpdates). */
export function fakeTelegram(token = '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ012345') {
  return serve((req, st) => {
    const m = req.path.match(/^\/bot([^/]+)\/(\w+)/);
    if (!m || m[1] !== token) return { status: 401, body: { ok: false, description: 'Unauthorized' } };
    const sent: any[] = (st.sent ||= []);
    const updates: any[] = (st.updates ||= []);
    switch (m[2]) {
      case 'getMe':
        return { body: { ok: true, result: { id: 1, is_bot: true, username: 'padaria_bot' } } };
      case 'setWebhook':
      case 'deleteWebhook':
        st.webhook = m[2] === 'setWebhook' ? req.body?.url : null;
        return { body: { ok: true, result: true } };
      case 'sendMessage':
        sent.push(req.body);
        return { body: { ok: true, result: { message_id: 1000 + sent.length } } };
      case 'getUpdates': {
        const offset = Number(req.body?.offset ?? 0);
        return { body: { ok: true, result: updates.filter((u) => u.update_id >= offset) } };
      }
      default:
        return { status: 404, body: { ok: false, description: 'Not Found' } };
    }
  }, {});
}
