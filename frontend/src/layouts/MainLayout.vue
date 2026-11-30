<template>
  <q-layout view="lHh Lpr lFf">
    <q-header class="bg-white text-dark" bordered>
      <q-toolbar>
        <q-btn flat round dense icon="menu" aria-label="Abrir menu" @click="drawer = !drawer" />
        <q-toolbar-title class="text-weight-bold">{{ $route.meta.label || brand.appName }}</q-toolbar-title>
        <div class="q-mr-md wb-muted gt-xs">{{ auth.user?.tenant?.name }}</div>
        <q-btn flat round>
          <q-avatar size="34px" color="primary" text-color="white">{{ initials }}</q-avatar>
          <q-menu anchor="bottom right" self="top right">
            <q-list style="min-width: 220px">
              <q-item>
                <q-item-section>
                  <q-item-label class="text-weight-bold">{{ auth.user?.name }}</q-item-label>
                  <q-item-label caption>{{ auth.user?.email }} · {{ roleLabel }}</q-item-label>
                </q-item-section>
              </q-item>
              <q-separator />
              <q-item v-if="auth.can('ADMIN') && !auth.isSuper" v-close-popup clickable to="/financeiro">
                <q-item-section avatar><q-icon name="receipt_long" /></q-item-section>
                <q-item-section>Financeiro</q-item-section>
              </q-item>
              <q-item v-if="auth.can('ADMIN') && !auth.isSuper" v-close-popup clickable to="/afiliado">
                <q-item-section avatar><q-icon name="handshake" /></q-item-section>
                <q-item-section>Indique e ganhe</q-item-section>
              </q-item>
              <q-item v-close-popup clickable to="/aparencia">
                <q-item-section avatar><q-icon name="palette" /></q-item-section>
                <q-item-section>Aparência</q-item-section>
              </q-item>
              <q-item v-close-popup clickable to="/ajuda">
                <q-item-section avatar><q-icon name="help_outline" /></q-item-section>
                <q-item-section>Ajuda</q-item-section>
              </q-item>
              <q-item v-close-popup clickable @click="logout">
                <q-item-section avatar><q-icon name="logout" /></q-item-section>
                <q-item-section>Sair</q-item-section>
              </q-item>
            </q-list>
          </q-menu>
        </q-btn>
      </q-toolbar>
    </q-header>

    <q-drawer v-model="drawer" show-if-above bordered :width="260" class="bg-white column no-wrap">
      <div class="q-pa-md row items-center no-wrap">
        <template v-if="saasMode">
          <q-avatar color="primary" text-color="white" size="36px" icon="admin_panel_settings" />
          <div class="q-ml-sm">
            <div class="text-h6 text-weight-bold">Painel SaaS</div>
            <div class="text-caption wb-muted">{{ brand.appName }}</div>
          </div>
        </template>
        <img v-else-if="brand.logo" :src="brand.logo" :alt="brand.appName" class="brand-logo" />
        <template v-else>
          <q-avatar color="primary" text-color="white" size="36px" class="text-weight-bold">{{ brand.initial }}</q-avatar>
          <div class="q-ml-sm text-h6 text-weight-bold ellipsis">{{ brand.appName }}</div>
        </template>
      </div>
      <q-list padding class="col scroll">
        <template v-for="section in visibleMenu" :key="section.title || 'principal'">
          <q-item-label v-if="section.title" header class="text-uppercase text-caption text-weight-bold">{{ section.title }}</q-item-label>
          <q-item
            v-for="item in section.items"
            :key="item.path"
            :to="item.path"
            exact
            :active="isActive(item)"
            clickable
            active-class="menu-active"
            class="q-mx-sm rounded-borders menu-item"
          >
            <q-item-section avatar><q-icon :name="item.icon" /></q-item-section>
            <q-item-section>{{ item.label }}</q-item-section>
            <q-item-section v-if="item.path === '/chat-interno' && chatUnread" side>
              <q-badge rounded color="negative" :label="chatUnread" />
            </q-item-section>
            <q-item-section v-if="!item.page && !item.hub" side>
              <q-icon name="schedule" size="16px" color="grey-5" :aria-label="`Chega na Etapa ${item.stage}`"><q-tooltip>Chega na Etapa {{ item.stage }}</q-tooltip></q-icon>
            </q-item-section>
          </q-item>
        </template>
      </q-list>
      <q-list v-if="saasMode" class="saas-exit">
        <q-item clickable to="/home" class="q-mx-sm q-my-sm rounded-borders menu-item">
          <q-item-section avatar><q-icon name="logout" /></q-item-section>
          <q-item-section>
            <q-item-label>Sair do Painel SaaS</q-item-label>
            <q-item-label caption>Voltar ao sistema</q-item-label>
          </q-item-section>
        </q-item>
      </q-list>
    </q-drawer>

    <q-page-container>
      <div v-if="announcements.length" class="q-px-md q-pt-md">
        <q-banner v-for="a in announcements" :key="a.id" dense rounded class="q-mb-sm" :class="levelClass[a.level]">
          <template #avatar><q-icon :name="levelIcon[a.level]" /></template>
          <div class="text-weight-bold">{{ a.title }}</div>
          <div class="announcement-body">{{ a.body }}</div>
          <template #action><q-btn flat dense no-caps label="Entendi" @click="dismiss(a)" /></template>
        </q-banner>
      </div>
      <router-view />
    </q-page-container>
  </q-layout>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { getSocket } from '@/socket';
import { menu, saasMenu } from '@/menu';
import { useAuth } from '@/stores/auth';
import { useBranding } from '@/stores/branding';
import { api } from '@/api';

const auth = useAuth();
const brand = useBranding();
const announcements = ref([]);
const levelClass = { info: 'bg-indigo-1 text-indigo-10', warning: 'bg-orange-1 text-orange-10', success: 'bg-green-1 text-green-10' };
const levelIcon = { info: 'campaign', warning: 'warning', success: 'celebration' };
async function dismiss(a) {
  announcements.value = announcements.value.filter((x) => x.id !== a.id);
  await api.post(`/announcements/${a.id}/read`).catch(() => {});
}
onMounted(async () => {
  brand.load();
  try {
    announcements.value = (await api.get('/announcements')).data;
  } catch {
    /* comunicados são opcionais */
  }
});
const router = useRouter();
const drawer = ref(false);

const roleNames = { SUPER: 'Super admin', ADMIN: 'Administrador', SUPERVISOR: 'Supervisor', AGENT: 'Atendente' };
const roleLabel = computed(() => roleNames[auth.user?.role] || '');
const initials = computed(() =>
  (auth.user?.name || '?').split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase(),
);

/** Dentro do Painel SaaS o menu lateral troca para as categorias da plataforma. */
const saasMode = computed(() => !!route.meta.saas && auth.isSuper);
const visibleMenu = computed(() =>
  (saasMode.value ? saasMenu : menu)
    .filter((s) => !s.role || auth.can(s.role))
    .map((s) => ({ ...s, items: s.items.filter((i) => (!i.role || auth.can(i.role)) && !(i.hideForSuper && auth.isSuper)) }))
    .filter((s) => s.items.length),
);

// Destaca o item do menu da tela aberta, inclusive quando ela está dentro de uma tela-cartão.
const route = useRoute();
const isActive = (item) => route.path === item.path || route.meta.parent === item.path;

// Número de mensagens não lidas do chat interno.
const chatUnread = ref(0);
const loadUnread = () => api.get('/internal-chat/unread').then((r) => (chatUnread.value = r.data.total)).catch(() => {});
const socket = getSocket();
const onInternal = (e) => {
  if (e.message?.userId !== auth.user?.id && route.path !== '/chat-interno') chatUnread.value++;
};
watch(() => route.path, (p, old) => {
  if (old === '/chat-interno' || p === '/chat-interno') setTimeout(loadUnread, 800);
});
onMounted(() => {
  loadUnread();
  socket.on('internal:message', onInternal);
});
onBeforeUnmount(() => socket.off('internal:message', onInternal));

async function logout() {
  await auth.logout();
  router.push('/login');
}
</script>

<style scoped>
.brand-logo { max-height: 40px; max-width: 200px; }
.menu-item { min-height: 44px; margin-bottom: 2px; font-weight: 500; }
.menu-active { color: var(--q-primary); background: color-mix(in srgb, var(--q-primary) 12%, transparent); }
.announcement-body { white-space: pre-wrap; }
</style>

<style>
.saas-exit { border-top: 1px solid rgba(0, 0, 0, 0.08); }
</style>
