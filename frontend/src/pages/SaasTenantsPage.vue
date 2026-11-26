<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Empresas</h2>
        <div class="wb-muted">Clientes que usam o Whabixx</div>
      </div>
      <q-btn color="primary" unelevated icon="add_business" label="Nova empresa" @click="openForm()" />
    </div>

    <q-card class="wb-card">
      <q-table :rows="rows" :columns="columns" row-key="id" flat :loading="loading" :filter="filter"
        no-data-label="Nenhuma empresa" :pagination="{ rowsPerPage: 20 }">
        <template #top-right>
          <q-input v-model="filter" dense outlined placeholder="Buscar" clearable>
            <template #prepend><q-icon name="search" /></template>
          </q-input>
        </template>
        <template #body-cell-status="p">
          <q-td :props="p"><q-badge :color="statusColor[p.value]" :label="statusNames[p.value]" /></q-td>
        </template>
        <template #body-cell-actions="p">
          <q-td :props="p" class="text-right">
            <q-btn flat round dense icon="receipt_long" aria-label="Gerar fatura agora" @click="generateInvoice(p.row)"><q-tooltip>Gerar fatura agora</q-tooltip></q-btn>
            <q-btn flat round dense icon="edit" aria-label="Editar" @click="openForm(p.row)" />
          </q-td>
        </template>
      </q-table>
    </q-card>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 480px; max-width: 95vw">
        <q-card-section class="text-h6">{{ form.id ? 'Editar empresa' : 'Nova empresa' }}</q-card-section>
        <q-form @submit="save">
          <q-card-section class="q-gutter-md">
            <q-input v-model="form.name" label="Nome da empresa" outlined :rules="[(v) => (v && v.trim().length >= 2) || 'Mínimo 2 caracteres']" />
            <q-select v-model="form.planId" :options="planOptions" emit-value map-options label="Plano" outlined
              :rules="[(v) => !!v || 'Escolha um plano']" />
            <q-input v-model="form.dueDate" type="date" label="Vencimento" outlined stack-label />
            <q-select v-if="form.id" v-model="form.status" :options="statusOptions" emit-value map-options label="Situação" outlined />
            <template v-if="!form.id">
              <div class="text-subtitle2 q-mt-md">Administrador da empresa</div>
              <q-input v-model="form.admin.name" label="Nome" outlined :rules="[(v) => (v && v.trim().length >= 2) || 'Mínimo 2 caracteres']" />
              <q-input v-model="form.admin.email" type="email" label="E-mail" outlined :rules="[(v) => !!v || 'Informe o e-mail']" />
              <q-input v-model="form.admin.password" type="password" label="Senha inicial" outlined autocomplete="new-password"
                :rules="[(v) => (v && v.length >= 8) || 'Mínimo 8 caracteres']" />
            </template>
          </q-card-section>
          <q-card-actions align="right">
            <q-btn flat label="Cancelar" v-close-popup />
            <q-btn type="submit" color="primary" unelevated label="Salvar" :loading="saving" />
          </q-card-actions>
        </q-form>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';

const $q = useQuasar();
const rows = ref([]);
const plans = ref([]);
const loading = ref(false);
const saving = ref(false);
const filter = ref('');
const dialog = ref(false);
const form = ref({});

const statusNames = { ACTIVE: 'Ativa', INACTIVE: 'Inativa', BLOCKED: 'Bloqueada' };
const statusColor = { ACTIVE: 'positive', INACTIVE: 'grey-7', BLOCKED: 'negative' };
const statusOptions = Object.entries(statusNames).map(([value, label]) => ({ value, label }));
const planOptions = computed(() => plans.value.map((p) => ({ value: p.id, label: p.name })));
const fmtDate = (v) => (v ? new Date(v).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : '—');
const columns = [
  { name: 'id', label: '#', field: 'id', align: 'left', sortable: true },
  { name: 'name', label: 'Empresa', field: 'name', align: 'left', sortable: true },
  { name: 'plan', label: 'Plano', field: (r) => r.plan?.name, align: 'left', sortable: true },
  { name: 'userCount', label: 'Usuários', field: 'userCount', align: 'left', sortable: true },
  { name: 'dueDate', label: 'Vencimento', field: 'dueDate', format: fmtDate, align: 'left', sortable: true },
  { name: 'status', label: 'Situação', field: 'status', align: 'left', sortable: true },
  { name: 'actions', label: '', field: 'id', align: 'right' },
];

async function load() {
  loading.value = true;
  try {
    const [t, p] = await Promise.all([api.get('/tenants'), api.get('/plans')]);
    rows.value = t.data;
    plans.value = p.data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loading.value = false;
  }
}

function openForm(t) {
  form.value = t
    ? { id: t.id, name: t.name, planId: t.planId, status: t.status, dueDate: t.dueDate ? t.dueDate.slice(0, 10) : '' }
    : { name: '', planId: plans.value[0]?.id, dueDate: '', admin: { name: '', email: '', password: '' } };
  dialog.value = true;
}

async function save() {
  saving.value = true;
  try {
    const { id, dueDate, ...data } = form.value;
    const payload = { ...data, dueDate: dueDate || (id ? null : undefined) };
    if (id) await api.put(`/tenants/${id}`, payload);
    else await api.post('/tenants', payload);
    dialog.value = false;
    $q.notify({ type: 'positive', message: 'Empresa salva' });
    load();
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    saving.value = false;
  }
}

function generateInvoice(t) {
  $q.dialog({ title: 'Gerar fatura', message: `Gerar agora a fatura do próximo vencimento de ${t.name}?`, cancel: true }).onOk(async () => {
    try {
      await api.post(`/saas/tenants/${t.id}/invoices`);
      $q.notify({ type: 'positive', message: 'Fatura gerada. Veja em Financeiro da plataforma.' });
    } catch (e) {
      $q.notify({ type: 'negative', message: errorMessage(e) });
    }
  });
}

onMounted(load);
</script>
