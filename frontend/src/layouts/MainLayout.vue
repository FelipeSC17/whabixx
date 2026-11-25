<template>
  <q-layout view="lHh Lpr lFf">
    <q-header class="bg-white text-dark" bordered>
      <q-toolbar>
        <q-btn flat round dense icon="menu" aria-label="Abrir menu" @click="drawer = !drawer" />
        <q-toolbar-title class="text-weight-bold">{{ $route.meta.label || 'Whabixx' }}</q-toolbar-title>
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
        <q-avatar color="primary" text-color="white" size="36px" class="text-weight-bold">W</q-avatar>
        <div class="q-ml-sm text-h6 text-weight-bold">Whabixx</div>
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
      <router-view />
    </q-page-container>
  </q-layout>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { menu } from '@/menu';
import { useAuth } from '@/stores/auth';

const auth = useAuth();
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
    .map((s) => ({ ...s, items: s.items.filter((i) => !i.role || auth.can(i.role)) }))
    .filter((s) => s.items.length),
);

async function logout() {
  await auth.logout();
  router.push('/login');
}
</script>
