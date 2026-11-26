<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Histórico de automações</h2>
        <div class="wb-muted">As últimas 100 vezes em que uma regra agiu</div>
      </div>
      <q-btn flat round icon="refresh" aria-label="Atualizar" :loading="loading" @click="load" />
    </div>
    <q-card class="wb-card">
      <q-table :rows="rows" :columns="columns" row-key="id" flat :loading="loading" no-data-label="Nenhuma automação disparou ainda"
        :pagination="{ rowsPerPage: 25 }">
        <template #body-cell-ticketId="p">
          <q-td :props="p"><router-link :to="{ path: '/atendimento', query: { tab: 'CLOSED', t: p.value } }">#{{ p.value }}</router-link></q-td>
        </template>
      </q-table>
    </q-card>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';

const $q = useQuasar();
const rows = ref([]);
const loading = ref(false);
const columns = [
  { name: 'createdAt', label: 'Quando', field: 'createdAt', format: (v) => new Date(v).toLocaleString('pt-BR'), align: 'left' },
  { name: 'rule', label: 'Regra', field: (r) => r.rule.name, align: 'left' },
  { name: 'summary', label: 'O que fez', field: 'summary', align: 'left' },
  { name: 'ticketId', label: 'Atendimento', field: 'ticketId', align: 'left' },
];
async function load() {
  loading.value = true;
  try {
    rows.value = (await api.get('/automation-logs')).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loading.value = false;
  }
}
onMounted(load);
</script>
