<template>
  <q-page padding>
    <div class="row items-center q-mb-md q-col-gutter-sm">
      <div class="col-12 col-md">
        <h2 class="wb-page-title">Uso por empresa</h2>
        <div class="wb-muted">Quanto cada empresa usa do plano e o movimento dos últimos 30 dias</div>
      </div>
      <div class="col-auto">
        <q-input v-model="filter" outlined dense clearable placeholder="Buscar empresa"><template #prepend><q-icon name="search" /></template></q-input>
      </div>
      <div class="col-auto"><q-btn outline color="primary" icon="download" label="Planilha" :disable="!rows.length" @click="exportCsv" /></div>
    </div>
    <q-card class="wb-card">
      <q-table :rows="rows" :columns="columns" row-key="id" flat :filter="filter" :loading="loading" :pagination="{ rowsPerPage: 25, sortBy: 'messages30d', descending: true }">
        <template #body-cell-users="p">
          <q-td :props="p">
            {{ p.row.users }} / {{ p.row.maxUsers }}
            <q-linear-progress :value="p.row.maxUsers ? p.row.users / p.row.maxUsers : 0" :color="p.row.users >= p.row.maxUsers ? 'warning' : 'primary'" rounded size="4px" class="q-mt-xs" style="width: 70px" />
          </q-td>
        </template>
        <template #body-cell-connections="p">
          <q-td :props="p">
            {{ p.row.connections }} / {{ p.row.maxConnections }}
            <q-linear-progress :value="p.row.maxConnections ? p.row.connections / p.row.maxConnections : 0" :color="p.row.connections >= p.row.maxConnections ? 'warning' : 'primary'" rounded size="4px" class="q-mt-xs" style="width: 70px" />
          </q-td>
        </template>
        <template #body-cell-status="p">
          <q-td :props="p"><q-badge :color="statusColor[p.value]" :label="statusName[p.value]" /></q-td>
        </template>
      </q-table>
    </q-card>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { downloadCsv } from '@/utils/format';
import { fmtDateTime } from '@/utils/dates';

const $q = useQuasar();
const rows = ref([]);
const loading = ref(false);
const filter = ref('');
const statusName = { ACTIVE: 'Ativa', INACTIVE: 'Inativa', BLOCKED: 'Bloqueada' };
const statusColor = { ACTIVE: 'positive', INACTIVE: 'grey-7', BLOCKED: 'negative' };
const n = (v) => Number(v ?? 0).toLocaleString('pt-BR');
const columns = [
  { name: 'name', label: 'Empresa', field: 'name', align: 'left', sortable: true },
  { name: 'status', label: 'Situação', field: 'status', align: 'left' },
  { name: 'plan', label: 'Plano', field: 'plan', align: 'left', sortable: true },
  { name: 'users', label: 'Usuários', field: 'users', align: 'left', sortable: true },
  { name: 'connections', label: 'Conexões', field: 'connections', align: 'left', sortable: true },
  { name: 'contacts', label: 'Contatos', field: 'contacts', format: n, align: 'right', sortable: true },
  { name: 'tickets30d', label: 'Atendimentos (30 d)', field: 'tickets30d', format: n, align: 'right', sortable: true },
  { name: 'messages30d', label: 'Mensagens (30 d)', field: 'messages30d', format: n, align: 'right', sortable: true },
  { name: 'lastActivity', label: 'Última atividade', field: 'lastActivity', format: (v) => (v ? fmtDateTime(v) : '—'), align: 'left', sortable: true },
];
function exportCsv() {
  downloadCsv('uso-por-empresa.csv', columns.map((c) => ({ key: c.field, label: c.label, type: c.name === 'lastActivity' ? 'datetime' : undefined })), rows.value);
}
onMounted(async () => {
  loading.value = true;
  try {
    rows.value = (await api.get('/saas/usage')).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loading.value = false;
  }
});
</script>
