<template>
  <q-page padding>
    <div class="q-mb-md">
      <h2 class="wb-page-title">Financeiro da plataforma</h2>
      <div class="wb-muted">Faturas de todas as empresas: o que entrou, o que está em aberto e o que atrasou</div>
    </div>

    <div v-if="summary" class="row q-col-gutter-md q-mb-md">
      <div v-for="k in kpis" :key="k.label" class="col-6 col-md-3">
        <q-card class="wb-card"><q-card-section>
          <div class="text-caption wb-muted">{{ k.label }}</div>
          <div class="text-h5 text-weight-bold" :class="k.cls">{{ k.value }}</div>
          <div v-if="k.hint" class="text-caption wb-muted">{{ k.hint }}</div>
        </q-card-section></q-card>
      </div>
    </div>

    <q-tabs v-model="status" dense align="left" active-color="primary" indicator-color="primary" class="q-mb-sm" @update:model-value="load">
      <q-tab name="NOTIFIED" no-caps>
        <div class="row items-center no-wrap">Pagamento informado<q-badge v-if="notifiedCount" color="orange-8" class="q-ml-xs" :label="notifiedCount" /></div>
      </q-tab>
      <q-tab name="OVERDUE" label="Vencidas" no-caps />
      <q-tab name="PENDING" label="Em aberto" no-caps />
      <q-tab name="PAID" label="Pagas" no-caps />
      <q-tab name="CANCELED" label="Canceladas" no-caps />
    </q-tabs>

    <q-card class="wb-card">
      <q-table :rows="items" :columns="columns" row-key="id" flat :loading="loading" no-data-label="Nenhuma fatura aqui" :pagination="{ rowsPerPage: 25 }">
        <template #body-cell-tenant="p">
          <q-td :props="p">
            {{ p.row.tenant.name }}
            <q-badge v-if="p.row.tenant.status !== 'ACTIVE'" color="negative" outline class="q-ml-xs" label="bloqueada" />
          </q-td>
        </template>
        <template #body-cell-status="p">
          <q-td :props="p">
            <q-badge :color="badge(p.row).color" :label="badge(p.row).label" />
            <div v-if="p.row.gatewayError" class="text-caption text-negative">{{ p.row.gatewayError }}</div>
          </q-td>
        </template>
        <template #body-cell-actions="p">
          <q-td :props="p" class="text-right">
            <template v-if="p.row.status === 'PENDING'">
              <q-btn flat dense no-caps color="positive" icon="check" label="Confirmar pagamento" @click="markPaid(p.row)" />
              <q-btn flat dense round icon="block" color="negative" aria-label="Cancelar fatura" @click="cancel(p.row)" />
            </template>
          </q-td>
        </template>
      </q-table>
    </q-card>
  </q-page>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { money } from '@/utils/dates';

const $q = useQuasar();
const status = ref('NOTIFIED');
const items = ref([]);
const summary = ref(null);
const notifiedCount = ref(0);
const loading = ref(false);
const brl = (c) => money((c || 0) / 100);
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : '—');
const columns = [
  { name: 'id', label: 'Nº', field: 'id', align: 'left' },
  { name: 'tenant', label: 'Empresa', field: (r) => r.tenant.name, align: 'left', sortable: true },
  { name: 'description', label: 'Descrição', field: 'description', align: 'left' },
  { name: 'dueDate', label: 'Vencimento', field: 'dueDate', format: fmtDate, align: 'left', sortable: true },
  { name: 'amount', label: 'Valor', field: 'amountCents', format: brl, align: 'right', sortable: true },
  { name: 'status', label: 'Situação', field: 'status', align: 'left' },
  { name: 'paidAt', label: 'Paga em', field: 'paidAt', format: fmtDate, align: 'left' },
  { name: 'actions', label: '', field: 'id', align: 'right' },
];
const kpis = computed(() => [
  { label: 'Receita mensal recorrente', value: brl(summary.value.mrr), hint: 'Soma dos planos das empresas ativas' },
  { label: 'Recebido este mês', value: brl(summary.value.paidThisMonth), cls: 'text-positive' },
  { label: 'A vencer', value: brl(summary.value.open) },
  { label: 'Em atraso', value: brl(summary.value.overdue), cls: summary.value.overdue ? 'text-negative' : '', hint: `${summary.value.overdueCount} faturas` },
]);
const badge = (i) =>
  i.status === 'PAID' ? { label: 'Paga', color: 'positive' } : i.status === 'CANCELED' ? { label: 'Cancelada', color: 'grey-6' }
    : i.notifiedAt ? { label: 'Pagamento informado', color: 'orange-8' } : i.overdue ? { label: 'Vencida', color: 'negative' } : { label: 'Em aberto', color: 'blue-grey' };
const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });

async function load() {
  loading.value = true;
  try {
    const { data } = await api.get('/saas/invoices', { params: { status: status.value } });
    items.value = data.items;
    summary.value = data.summary;
    if (status.value === 'NOTIFIED') notifiedCount.value = data.items.length;
  } catch (e) {
    fail(e);
  } finally {
    loading.value = false;
  }
}
function markPaid(i) {
  $q.dialog({ title: 'Confirmar pagamento', message: `Confirmar que ${i.tenant.name} pagou ${brl(i.amountCents)}? O vencimento avança um mês e a empresa é desbloqueada, se estiver.`, cancel: true }).onOk(async () => {
    try {
      await api.post(`/saas/invoices/${i.id}/mark-paid`);
      $q.notify({ type: 'positive', message: 'Pagamento confirmado' });
      load();
    } catch (e) {
      fail(e);
    }
  });
}
function cancel(i) {
  $q.dialog({ title: 'Cancelar fatura', message: `Cancelar a fatura nº ${i.id} de ${i.tenant.name}?`, cancel: true }).onOk(async () => {
    try {
      await api.post(`/saas/invoices/${i.id}/cancel`);
      load();
    } catch (e) {
      fail(e);
    }
  });
}
onMounted(load);
</script>
