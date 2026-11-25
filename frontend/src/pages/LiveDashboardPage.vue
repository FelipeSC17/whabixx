<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Painel de atendimentos</h2>
        <div class="wb-muted">Atualiza sozinho a cada nova mensagem ou mudança</div>
      </div>
      <q-btn flat round icon="refresh" aria-label="Atualizar" :loading="loading" @click="load" />
    </div>

    <div class="row q-col-gutter-md q-mb-md">
      <div v-for="c in cards" :key="c.label" class="col-12 col-sm-4">
        <q-card class="wb-card">
          <q-card-section class="row items-center no-wrap">
            <q-avatar :color="c.color" text-color="white" :icon="c.icon" />
            <div class="q-ml-md">
              <div class="text-caption wb-muted">{{ c.label }}</div>
              <div class="text-h5 text-weight-bold">{{ c.value }}</div>
            </div>
          </q-card-section>
        </q-card>
      </div>
    </div>

    <div class="row q-col-gutter-md">
      <div class="col-12 col-md-5">
        <q-card class="wb-card">
          <q-card-section class="text-subtitle1 text-weight-bold">Aguardando por fila</q-card-section>
          <q-list separator>
            <q-item v-if="!data.pendingByQueue?.length"><q-item-section class="wb-muted">Ninguém aguardando. 🎉</q-item-section></q-item>
            <q-item v-for="q in data.pendingByQueue" :key="q.queueId ?? 0">
              <q-item-section avatar><div class="dot" :style="{ background: q.color }" /></q-item-section>
              <q-item-section>
                <q-item-label>{{ q.name }}</q-item-label>
                <q-item-label caption>Mais antigo esperando há {{ waited(q.oldestWaitingSince) }}</q-item-label>
              </q-item-section>
              <q-item-section side><q-badge color="orange-8" :label="q.count" /></q-item-section>
            </q-item>
          </q-list>
        </q-card>
      </div>
      <div class="col-12 col-md-7">
        <q-card class="wb-card">
          <q-table :rows="data.agents || []" :columns="columns" row-key="id" flat dense hide-pagination :pagination="{ rowsPerPage: 0 }"
            title="Atendentes" no-data-label="Nenhum usuário" />
        </q-card>
      </div>
    </div>
  </q-page>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { getSocket } from '@/socket';

const $q = useQuasar();
const data = ref({});
const loading = ref(false);
const roleNames = { SUPER: 'Super admin', ADMIN: 'Administrador', SUPERVISOR: 'Supervisor', AGENT: 'Atendente' };
const columns = [
  { name: 'name', label: 'Nome', field: 'name', align: 'left', sortable: true },
  { name: 'role', label: 'Perfil', field: 'role', format: (v) => roleNames[v], align: 'left' },
  { name: 'open', label: 'Atendendo agora', field: 'open', align: 'center', sortable: true },
  { name: 'closedToday', label: 'Encerrados hoje', field: 'closedToday', align: 'center', sortable: true },
];
const cards = computed(() => [
  { label: 'Aguardando', value: data.value.totals?.pending ?? 0, icon: 'hourglass_top', color: 'orange-8' },
  { label: 'Em atendimento', value: data.value.totals?.open ?? 0, icon: 'forum', color: 'primary' },
  { label: 'Encerrados hoje', value: data.value.totals?.closedToday ?? 0, icon: 'task_alt', color: 'positive' },
]);
function waited(iso) {
  if (!iso) return '—';
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

async function load() {
  loading.value = true;
  try {
    data.value = (await api.get('/dashboard/live')).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loading.value = false;
  }
}
// Recarrega no máximo a cada 2 s quando chegam eventos em sequência.
let pending = null;
const schedule = () => {
  if (pending) return;
  pending = setTimeout(() => {
    pending = null;
    load();
  }, 2000);
};

const socket = getSocket();
onMounted(() => {
  load();
  socket.on('ticket:update', schedule);
});
onBeforeUnmount(() => {
  socket.off('ticket:update', schedule);
  clearTimeout(pending);
});
</script>

<style scoped>
.dot { width: 12px; height: 12px; border-radius: 50%; }
</style>
