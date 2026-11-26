<template>
  <q-page padding>
    <div class="q-mb-md">
      <h2 class="wb-page-title">Afiliados</h2>
      <div class="wb-muted">Empresas que indicaram outras e quanto elas têm a receber. Pague pelo Pix informado e marque como pago.</div>
    </div>
    <q-card class="wb-card">
      <q-table :rows="rows" :columns="columns" row-key="tenantId" flat :loading="loading" no-data-label="Nenhuma comissão ainda" :pagination="{ rowsPerPage: 25 }">
        <template #body-cell-payoutPix="p">
          <q-td :props="p">
            <span v-if="p.value">{{ p.value }} <q-btn flat dense round size="sm" icon="content_copy" aria-label="Copiar chave Pix" @click="copy(p.value)" /></span>
            <span v-else class="wb-muted">não informada</span>
          </q-td>
        </template>
        <template #body-cell-actions="p">
          <q-td :props="p" class="text-right">
            <q-btn v-if="p.row.pending" unelevated dense no-caps color="positive" icon="paid" label="Marcar como pago" @click="pay(p.row)" />
          </q-td>
        </template>
      </q-table>
    </q-card>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { copyToClipboard, useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { money } from '@/utils/dates';

const $q = useQuasar();
const rows = ref([]);
const loading = ref(false);
const brl = (c) => money((c || 0) / 100);
const columns = [
  { name: 'name', label: 'Empresa', field: 'name', align: 'left', sortable: true },
  { name: 'referred', label: 'Indicadas', field: 'referred', align: 'right', sortable: true },
  { name: 'pending', label: 'A pagar', field: 'pending', format: brl, align: 'right', sortable: true },
  { name: 'paid', label: 'Já pago', field: 'paid', format: brl, align: 'right' },
  { name: 'payoutPix', label: 'Chave Pix', field: 'payoutPix', align: 'left' },
  { name: 'actions', label: '', field: 'tenantId', align: 'right' },
];
async function load() {
  loading.value = true;
  try {
    rows.value = (await api.get('/saas/affiliates')).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loading.value = false;
  }
}
async function copy(v) {
  await copyToClipboard(v);
  $q.notify({ type: 'positive', message: 'Chave copiada' });
}
function pay(r) {
  $q.dialog({ title: 'Marcar como pago', message: `Confirma que pagou ${brl(r.pending)} para ${r.name}?`, cancel: true }).onOk(async () => {
    try {
      await api.post(`/saas/affiliates/${r.tenantId}/pay`);
      load();
    } catch (e) {
      $q.notify({ type: 'negative', message: errorMessage(e) });
    }
  });
}
onMounted(load);
</script>
