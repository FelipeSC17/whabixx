import type { FastifyInstance } from 'fastify';
import { Server } from 'socket.io';
import type { AuthUser } from './auth/guards.js';

/** Envio de eventos em tempo real para todos os usuários conectados de uma empresa. */
export interface Realtime {
  toTenant(tenantId: number, event: string, payload: unknown): void;
}

export const noopRealtime = (): Realtime => ({ toTenant: () => {} });

/** Liga o Socket.IO ao servidor HTTP do Fastify. Autentica pelo mesmo token de acesso da API. */
export function attachSocket(app: FastifyInstance) {
  const io = new Server(app.server, {
    path: '/socket.io',
    cors: { origin: app.config.FRONTEND_URL.split(','), credentials: true },
  });

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token as string | undefined;
    try {
      if (!token) throw new Error('sem token');
      socket.data.user = app.jwt.verify<AuthUser>(token);
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user as AuthUser;
    socket.join(`tenant:${user.tenantId}`);
  });

  app.realtime.toTenant = (tenantId, event, payload) => {
    io.to(`tenant:${tenantId}`).emit(event, payload);
  };
  app.addHook('onClose', async () => {
    io.close();
  });
  return io;
}
