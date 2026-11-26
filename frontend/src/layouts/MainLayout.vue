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

    <q-drawer v-model="drawer" show-if-above bordered :width="260" class="bg-white">
      <div class="q-pa-md row items-center no-wrap">
        <img v-if="brand.logo" :src="brand.logo" :alt="brand.appName" class="brand-logo" />
        <template v-else>
          <q-avatar color="primary" text-color="white" size="36px" class="text-weight-bold">{{ brand.initial }}</q-avatar>
          <div class="q-ml-sm text-h6 text-weight-bold ellipsis">{{ brand.appName }}</div>
        </template>
      </div>
      <q-list padding>
        <template v-for="section in visibleMenu" :key="section.title">
          <q-item-label header class="text-uppercase text-caption text-weight-bold">{{ section.title }}</q-item-label>
          <q-item
            v-for="item in section.items"
            :key="item.path"
            :to="item.path"
            clickable
            active-class="text-primary bg-indigo-1"
            class="q-mx-sm rounded-borders"
            dense
          >
            <q-item-section avatar><q-icon :name="item.icon" /></q-item-section>
            <q-item-section>{{ item.label }}</q-item-section>
            <q-item-section v-if="!item.page" side>
              <q-icon name="schedule" size="16px" color="grey-5" :aria-label="`Chega na Etapa ${item.stage}`"><q-tooltip>Chega na Etapa {{ item.stage }}</q-tooltip></q-icon>
            </q-item-section>
          </q-item>
        </template>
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
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { menu } from '@/menu';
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

const visibleMenu = computed(() =>
  menu
    .filter((s) => !s.role || auth.can(s.role))
    .map((s) => ({ ...s, items: s.items.filter((i) => (!i.role || auth.can(i.role)) && !(i.hideForSuper && auth.isSuper)) }))
    .filter((s) => s.items.length),
);

async function logout() {
  await auth.logout();
  router.push('/login');
}
</script>

<style scoped>
.brand-logo { max-height: 40px; max-width: 200px; }
.announcement-body { white-space: pre-wrap; }
</style>
