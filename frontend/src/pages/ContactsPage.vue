<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Contatos</h2>
        <div class="wb-muted">Clientes que falam com a sua empresa</div>
      </div>
      <q-btn color="primary" unelevated icon="person_add" label="Novo contato" @click="openForm()" />
    </div>

    <q-card class="wb-card">
      <q-table v-model:pagination="pagination" :rows="rows" :columns="columns" row-key="id" flat :loading="loading"
        no-data-label="Nenhum contato" :rows-per-page-options="[30, 50, 100]" @request="onRequest">
        <template #top-right>
          <q-input v-model="search" dense outlined debounce="400" placeholder="Buscar nome ou número" clearable>
            <template #prepend><q-icon name="search" /></template>
          </q-input>
        </template>
        <template #body-cell-tags="p">
          <q-td :props="p">
            <q-badge v-for="tg in p.row.tags" :key="tg.id" :style="{ background: tg.color }" :label="tg.name" class="q-mr-xs" />
          </q-td>
        </template>
        <template #body-cell-actions="p">
          <q-td :props="p" class="text-right no-wrap">
            <q-btn flat round dense icon="chat" color="primary" aria-label="Conversar" :loading="starting === p.row.id" @click="start(p.row)">
              <q-tooltip>Conversar</q-tooltip>
            </q-btn>
            <q-btn flat round dense icon="edit" aria-label="Editar" @click="openForm(p.row)" />
            <q-btn v-if="auth.can('ADMIN')" flat round dense icon="delete" color="negative" aria-label="Excluir" @click="remove(p.row)" />
          </q-td>
        </template>
      </q-table>
    </q-card>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 440px; max-width: 95vw">
        <q-card-section class="text-h6">{{ form.id ? 'Editar contato' : 'Novo contato' }}</q-card-section>
        <q-form @submit="save">
          <q-card-section class="q-gutter-md">
            <q-input v-model="form.name" label="Nome" outlined :rules="[(v) => !!v?.trim() || 'Informe o nome']" />
            <q-input v-model="form.number" label="WhatsApp (DDI + DDD + número)" outlined hint="Ex.: 5511999990000"
              :rules="[(v) => /^\d{10,15}$/.test((v || '').replace(/\D/g, '')) || 'Número com DDI e DDD']" />
            <q-input v-model="form.email" type="email" label="E-mail (opcional)" outlined />
            <q-input v-model="form.notes" type="textarea" autogrow label="Observações" outlined />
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
import { onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { fmtAddress } from '@/utils/format';
import { useAuth } from '@/stores/auth';

const $q = useQuasar();
const auth = useAuth();
const router = useRouter();
const rows = ref([]);
const loading = ref(false);
const saving = ref(false);
const starting = ref(null);
const search = ref('');
const dialog = ref(false);
const form = ref({});
const pagination = ref({ page: 1, rowsPerPage: 30, rowsNumber: 0 });
const columns = [
  { name: 'name', label: 'Nome', field: 'name', align: 'left' },
  { name: 'number', label: 'Canal / WhatsApp', field: 'number', format: (v) => fmtAddress(v), align: 'left' },
  { name: 'email', label: 'E-mail', field: 'email', align: 'left' },
  { name: 'tags', label: 'Etiquetas', field: 'tags', align: 'left' },
  { name: 'actions', label: '', field: 'id', align: 'right' },
];
const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });

async function load() {
  loading.value = true;
  try {
    const { data } = await api.get('/contacts', {
      params: { search: search.value || undefined, page: pagination.value.page, pageSize: pagination.value.rowsPerPage },
    });
    rows.value = data.items;
    pagination.value.rowsNumber = data.total;
  } catch (e) {
    fail(e);
  } finally {
    loading.value = false;
  }
}
function onRequest(props) {
  pagination.value = { ...pagination.value, ...props.pagination };
  load();
}

function openForm(c) {
  form.value = c ? { ...c, email: c.email || '', notes: c.notes || '' } : { name: '', number: '', email: '', notes: '' };
  dialog.value = true;
}

async function save() {
  saving.value = true;
  try {
    const { id, name, number, email, notes } = form.value;
    const payload = { name, number, email: email || '', notes: notes || undefined };
    if (id) await api.put(`/contacts/${id}`, payload);
    else await api.post('/contacts', payload);
    dialog.value = false;
    $q.notify({ type: 'positive', message: 'Contato salvo' });
    load();
  } catch (e) {
    fail(e);
  } finally {
    saving.value = false;
  }
}

async function start(c) {
  starting.value = c.id;
  try {
    const { data } = await api.post(`/contacts/${c.id}/start`);
    router.push({ path: '/atendimento', query: { tab: data.status, t: data.id } });
  } catch (e) {
    fail(e);
  } finally {
    starting.value = null;
  }
}

function remove(c) {
  $q.dialog({
    title: 'Excluir contato',
    message: `Excluir ${c.name}? Os atendimentos e mensagens dele também serão apagados. Não dá para desfazer.`,
    cancel: true,
    persistent: true,
  }).onOk(async () => {
    try {
      await api.delete(`/contacts/${c.id}`);
      $q.notify({ type: 'positive', message: 'Contato excluído' });
      load();
    } catch (e) {
      fail(e);
    }
  });
}

watch(search, () => {
  pagination.value.page = 1;
  load();
});
onMounted(load);
</script>
