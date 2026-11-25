<template>
  <q-page padding>
    <div class="q-mb-lg">
      <h2 class="wb-page-title">Olá, {{ firstName }}</h2>
      <div class="wb-muted">Bem-vindo ao Whabixx · {{ auth.user?.tenant?.name }}</div>
    </div>

    <div class="row q-col-gutter-md">
      <div v-for="card in cards" :key="card.label" class="col-12 col-sm-6 col-md-3">
        <q-card class="wb-card">
          <q-card-section class="row items-center no-wrap">
            <q-avatar :color="card.color" text-color="white" :icon="card.icon" />
            <div class="q-ml-md">
              <div class="wb-muted text-caption">{{ card.label }}</div>
              <div class="text-h6 text-weight-bold">{{ card.value }}</div>
            </div>
          </q-card-section>
        </q-card>
      </div>
    </div>

    <q-card class="wb-card q-mt-lg">
      <q-card-section>
        <div class="text-subtitle1 text-weight-bold">Construção do Whabixx</div>
        <div class="wb-muted">As áreas marcadas com "Etapa" no menu chegam nas próximas entregas.</div>
      </q-card-section>
    </q-card>
  </q-page>
</template>

<script setup>
import { computed } from 'vue';
import { useAuth } from '@/stores/auth';

const auth = useAuth();
const firstName = computed(() => (auth.user?.name || '').split(' ')[0]);
const plan = computed(() => auth.user?.tenant?.plan);
const cards = computed(() => [
  { label: 'Plano', value: plan.value?.name || '—', icon: 'workspace_premium', color: 'primary' },
  { label: 'Usuários no plano', value: plan.value?.maxUsers ?? '—', icon: 'group', color: 'secondary' },
  { label: 'Conexões no plano', value: plan.value?.maxConnections ?? '—', icon: 'smartphone', color: 'accent' },
  { label: 'Atendimentos hoje', value: '—', icon: 'forum', color: 'info' },
]);

auth.refreshMe().catch(() => {});
</script>
