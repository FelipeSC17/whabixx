import type { FastifyInstance } from 'fastify';
import { Server } from 'socket.io';
import type { AuthUser } from './auth/guards.js';

/** Eventos em tempo real e presença (quem está com o Whabixx aberto). */
export interface Realtime {
  toTenant(tenantId: number, event: string, payload: unknown): void;
  /** Só para estes usuários (chat interno). */
  toUsers(userIds: number[], event: string, payload: unknown): void;
  /** Usuários da empresa com o sistema aberto agora. */
  onlineUsers(tenantId: number): number[];
}

export const noopRealtime = (): Realtime => ({ toTenant: () => {}, toUsers: () => {}, onlineUsers: () => [] });

/** Liga o Socket.IO ao servidor HTTP do Fastify. Autentica pelo mesmo token de acesso da API. */
export function attachSocket(app: FastifyInstance) {
  const io = new Server(app.server, {
    path: '/socket.io',
    cors: { origin: app.config.FRONTEND_URL.split(','), credentials: true },
  });
  // tenantId -> (userId -> nº de abas/conexões abertas)
  const presence = new Map<number, Map<number, number>>();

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
    socket.join(`user:${user.sub}`);
    const users = presence.get(user.tenantId) ?? new Map<number, number>();
    presence.set(user.tenantId, users);
    users.set(user.sub, (users.get(user.sub) ?? 0) + 1);
    socket.on('disconnect', () => {
      const n = (users.get(user.sub) ?? 1) - 1;
      if (n <= 0) users.delete(user.sub);
      else users.set(user.sub, n);
    });
  });

  app.realtime.toTenant = (tenantId, event, payload) => {
    io.to(`tenant:${tenantId}`).emit(event, payload);
  };
  app.realtime.toUsers = (userIds, event, payload) => {
    if (userIds.length) io.to(userIds.map((id) => `user:${id}`)).emit(event, payload);
  };
  app.realtime.onlineUsers = (tenantId) => [...(presence.get(tenantId)?.keys() ?? [])];
  app.addHook('onClose', async () => {
    io.close();
  });
  return io;
}
