import { defineStore } from 'pinia';
import { api, sessionStore } from '@/api';

const rank = { AGENT: 1, SUPERVISOR: 2, ADMIN: 3, SUPER: 4 };

export const useAuth = defineStore('auth', {
  state: () => ({ user: sessionStore.get()?.user || null }),
  getters: {
    isLogged: (s) => !!s.user,
    isSuper: (s) => s.user?.role === 'SUPER',
  },
  actions: {
    can(role) {
      return !!this.user && rank[this.user.role] >= rank[role];
    },
    async login(email, password) {
      const { data } = await api.post('/auth/login', { email, password });
      sessionStore.set(data);
      this.user = data.user;
    },
    async signup(payload) {
      const { data } = await api.post('/auth/signup', payload);
      sessionStore.set(data);
      this.user = data.user;
    },
    async refreshMe() {
      const { data } = await api.get('/auth/me');
      const s = sessionStore.get();
      sessionStore.set({ ...s, user: data });
      this.user = data;
    },
    async logout() {
      const s = sessionStore.get();
      try {
        if (s?.refreshToken) await api.post('/auth/logout', { refreshToken: s.refreshToken });
      } catch {
        /* sessão já pode estar expirada; seguimos limpando localmente */
      }
      sessionStore.clear();
      this.user = null;
    },
  },
});
