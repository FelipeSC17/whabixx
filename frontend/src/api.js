import axios from 'axios';

// Base da API: em desenvolvimento passa pelo proxy do Vite (/api -> backend).
export const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || '/api' });

const KEY = 'whabixx.session';
export const sessionStore = {
  get: () => JSON.parse(localStorage.getItem(KEY) || 'null'),
  set: (s) => localStorage.setItem(KEY, JSON.stringify(s)),
  clear: () => localStorage.removeItem(KEY),
};

api.interceptors.request.use((cfg) => {
  const s = sessionStore.get();
  if (s?.accessToken) cfg.headers.Authorization = `Bearer ${s.accessToken}`;
  return cfg;
});

// Ao receber 401, tenta renovar a sessão uma única vez (pedidos simultâneos esperam a mesma renovação).
let refreshing = null;
api.interceptors.response.use(
  (r) => r,
  async (error) => {
    // Empresa com acesso suspenso por falta de pagamento: leva ao Financeiro.
    if (error.response?.status === 402 && !window.location.hash.startsWith('#/financeiro')) window.location.hash = '#/financeiro';
    const original = error.config;
    const s = sessionStore.get();
    const isAuthCall = original?.url?.startsWith('/auth/');
    if (error.response?.status === 401 && s?.refreshToken && !original._retry && !isAuthCall) {
      original._retry = true;
      refreshing ||= axios
        .post(`${api.defaults.baseURL}/auth/refresh`, { refreshToken: s.refreshToken })
        .then((r) => sessionStore.set(r.data))
        .catch(() => {
          sessionStore.clear();
          window.location.hash = '#/login';
          throw error;
        })
        .finally(() => {
          refreshing = null;
        });
      await refreshing;
      return api(original);
    }
    return Promise.reject(error);
  },
);

/** Mensagem amigável a partir de um erro da API. */
export const errorMessage = (e) =>
  e?.response?.data?.issues?.map((i) => i.message).join('; ') ||
  e?.response?.data?.message ||
  'Não foi possível concluir. Tente novamente.';
