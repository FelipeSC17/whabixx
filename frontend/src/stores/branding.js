import { defineStore } from 'pinia';
import { setCssVar } from 'quasar';
import { api } from '@/api';

/** Marca da plataforma (nome, logo, cor) configurada no Painel SaaS → Marca. */
export const useBranding = defineStore('branding', {
  state: () => ({
    loaded: false,
    appName: 'Whabixx',
    tagline: 'Atendimento inteligente para sua empresa',
    primaryColor: '#6d4df2',
    logo: '',
    supportWhatsapp: '',
    supportEmail: '',
    website: '',
    termsText: '',
    privacyText: '',
  }),
  getters: {
    initial: (s) => (s.appName || 'W').trim()[0].toUpperCase(),
  },
  actions: {
    async load(force = false) {
      if (this.loaded && !force) return;
      try {
        const { data } = await api.get('/public/branding');
        Object.assign(this, data, { loaded: true });
        this.apply();
      } catch {
        /* sem marca configurada: segue o padrão */
      }
    },
    apply() {
      if (this.primaryColor) setCssVar('primary', this.primaryColor);
      if (!document.title.includes('·')) document.title = `${this.appName} | ${this.tagline || 'Atendimento'}`;
    },
  },
});
