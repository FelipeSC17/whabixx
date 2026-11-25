import { io } from 'socket.io-client';
import { api, sessionStore } from '@/api';

// Conexão única de tempo real. O token é lido a cada (re)conexão.
let socket = null;

export function getSocket() {
  if (socket) return socket;
  socket = io({
    path: '/socket.io',
    autoConnect: true,
    auth: (cb) => cb({ token: sessionStore.get()?.accessToken }),
  });
  // Token de acesso expirou: uma chamada à API renova a sessão; depois reconecta.
  socket.on('connect_error', async (err) => {
    if (err.message !== 'unauthorized' || !sessionStore.get()?.refreshToken) return;
    try {
      await api.get('/auth/me');
      setTimeout(() => socket?.connect(), 500);
    } catch {
      /* sessão encerrada: o interceptor da API leva ao login */
    }
  });
  return socket;
}

export function closeSocket() {
  socket?.disconnect();
  socket = null;
}
