<template>
  <q-page padding>
    <div class="row items-center q-mb-md q-col-gutter-sm">
      <div class="col-12 col-md">
        <h2 class="wb-page-title">Acessos</h2>
        <div class="wb-muted">Entradas no sistema e tentativas que falharam (últimas 300)</div>
      </div>
      <div class="col-auto">
        <q-btn-toggle v-model="result" unelevated no-caps toggle-color="primary" color="white" text-color="grey-8" class="toggle" :options="results" @update:model-value="load" />
      </div>
      <div class="col-auto">
        <q-input v-model="email" outlined dense clearable debounce="400" placeholder="Filtrar por e-mail" @update:model-value="load"><template #prepend><q-icon name="search" /></template></q-input>
      </div>
    </div>
    <q-banner v-if="failures24h >= 10" rounded class="bg-orange-1 text-orange-10 q-mb-md">
      <template #avatar><q-icon name="warning" /></template>
      {{ failures24h }} tentativas de login falharam nas últimas 24 horas. Se for alguém tentando adivinhar senhas, o sistema já limita as tentativas por endereço.
    </q-banner>
    <q-card class="wb-card">
      <q-table :rows="rows" :columns="columns" row-key="id" flat :loading="loading" no-data-label="Nenhum acesso registrado" :pagination="{ rowsPerPage: 25 }">
        <template #body-cell-success="p">
          <q-td :props="p">
            <q-badge :color="p.value ? 'positive' : 'negative'" :label="p.value ? 'Entrou' : 'Falhou'" />
            <div v-if="p.row.reason" class="text-caption wb-muted">{{ p.row.reason }}</div>
          </q-td>
        </template>
        <template #body-cell-actions="p">
          <q-td :props="p" class="text-right">
            <q-btn v-if="p.row.userId && p.row.success" flat dense no-caps color="negative" icon="logout" label="Encerrar sessões" @click="revoke(p.row)" />
          </q-td>
        </template>
      </q-table>
    </q-card>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { fmtDateTime } from '@/utils/dates';

const $q = useQuasar();
const rows = ref([]);
const loading = ref(false);
const result = ref('all');
const email = ref('');
const failures24h = ref(0);
const results = [
  { value: 'all', label: 'Todos' },
  { value: 'success', label: 'Entradas' },
  { value: 'failure', label: 'Falhas' },
];
const device = (ua) => (!ua ? '—' : /mobile|android|iphone/i.test(ua) ? 'Celular' : /windows/i.test(ua) ? 'Windows' : /mac os/i.test(ua) ? 'Mac' : /linux/i.test(ua) ? 'Linux' : 'Outro');
const columns = [
  { name: 'createdAt', label: 'Quando', field: 'createdAt', format: (v) => fmtDateTime(v), align: 'left', sortable: true },
  { name: 'email', label: 'E-mail', field: 'email', align: 'left' },
  { name: 'success', label: 'Resultado', field: 'success', align: 'left' },
  { name: 'ip', label: 'Endereço IP', field: 'ip', align: 'left' },
  { name: 'device', label: 'Aparelho', field: (r) => device(r.userAgent), align: 'left' },
  { name: 'actions', label: '', field: 'id', align: 'right' },
];
async function load() {
  loading.value = true;
  try {
    const { data } = await api.get('/saas/logins', { params: { result: result.value, email: email.value || undefined } });
    rows.value = data.items;
    failures24h.value = data.failures24h;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loading.value = false;
  }
}
function revoke(r) {
  $q.dialog({ title: 'Encerrar sessões', message: `${r.email} vai precisar entrar de novo em todos os aparelhos.`, cancel: true }).onOk(async () => {
    try {
      const { data } = await api.post(`/saas/users/${r.userId}/revoke-sessions`);
      $q.notify({ type: 'positive', message: `${data.revoked} sessão(ões) encerrada(s)` });
    } catch (e) {
      $q.notify({ type: 'negative', message: errorMessage(e) });
    }
  });
}
onMounted(load);
</script>

<style scoped>
.toggle { border: 1px solid #e2def0; border-radius: 10px; overflow: hidden; }
</style>
