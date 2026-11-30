<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Mensagens agendadas</h2>
        <div class="wb-muted">Lembretes e avisos que saem sozinhos na data e hora marcadas</div>
      </div>
      <q-btn color="primary" unelevated icon="schedule_send" label="Agendar mensagem" @click="openForm" />
    </div>

    <q-tabs v-model="status" dense align="left" active-color="primary" indicator-color="primary" class="q-mb-sm" @update:model-value="load">
      <q-tab name="PENDING" label="Programadas" no-caps />
      <q-tab name="SENT" label="Enviadas" no-caps />
      <q-tab name="FAILED" label="Com falha" no-caps />
      <q-tab name="CANCELED" label="Canceladas" no-caps />
    </q-tabs>

    <q-card class="wb-card">
      <q-table :rows="rows" :columns="columns" row-key="id" flat :loading="loading" :no-data-label="'Nada por aqui'" :pagination="{ rowsPerPage: 20 }">
        <template #body-cell-body="p"><q-td :props="p" class="msg">{{ p.value }}<div v-if="p.row.error" class="text-caption text-negative">{{ p.row.error }}</div></q-td></template>
        <template #body-cell-actions="p">
          <q-td :props="p" class="text-right">
            <q-btn v-if="p.row.status === 'PENDING'" flat dense no-caps color="negative" icon="block" label="Cancelar" @click="cancel(p.row)" />
          </q-td>
        </template>
      </q-table>
    </q-card>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 480px; max-width: 95vw">
        <q-card-section class="text-h6">Agendar mensagem</q-card-section>
        <q-card-section class="q-gutter-md">
          <q-select v-model="form.contactId" :options="contactOptions" emit-value map-options use-input input-debounce="300" outlined
            label="Contato (digite para buscar)" @filter="searchContacts">
            <template #no-option><q-item><q-item-section class="wb-muted">Nenhum contato encontrado</q-item-section></q-item></template>
          </q-select>
          <q-input v-model="form.body" type="textarea" autogrow outlined label="Mensagem" />
          <q-input v-model="form.sendAt" type="datetime-local" outlined stack-label label="Enviar em" />
          <q-banner v-if="error" dense class="bg-red-1 text-negative rounded-borders">{{ error }}</q-banner>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancelar" v-close-popup />
          <q-btn color="primary" unelevated label="Agendar" :loading="saving" :disable="!form.contactId || !form.body || !form.sendAt" @click="save" />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { fmtAddress } from '@/utils/format';

const $q = useQuasar();
const status = ref('PENDING');
const rows = ref([]);
const loading = ref(false);
const saving = ref(false);
const dialog = ref(false);
const error = ref('');
const form = ref({});
const contactOptions = ref([]);
const columns = [
  { name: 'sendAt', label: 'Quando', field: 'sendAt', format: (v) => new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }), align: 'left', sortable: true },
  { name: 'contact', label: 'Contato', field: (r) => `${r.contact.name} (${fmtAddress(r.contact.number)})`, align: 'left' },
  { name: 'body', label: 'Mensagem', field: 'body', align: 'left' },
  { name: 'actions', label: '', field: 'id', align: 'right' },
];

async function load() {
  loading.value = true;
  try {
    rows.value = (await api.get('/scheduled-messages', { params: { status: status.value } })).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loading.value = false;
  }
}

function localNowPlus(min) {
  const d = new Date(Date.now() + min * 60000);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}
function openForm() {
  error.value = '';
  form.value = { contactId: null, body: '', sendAt: localNowPlus(60) };
  dialog.value = true;
}
async function searchContacts(val, update) {
  try {
    const { data } = await api.get('/contacts', { params: { search: val || undefined, pageSize: 20 } });
    update(() => (contactOptions.value = data.items.map((c) => ({ value: c.id, label: `${c.name} (${fmtAddress(c.number)})` }))));
  } catch {
    update(() => (contactOptions.value = []));
  }
}
async function save() {
  saving.value = true;
  error.value = '';
  try {
    await api.post('/scheduled-messages', { contactId: form.value.contactId, body: form.value.body, sendAt: new Date(form.value.sendAt).toISOString() });
    dialog.value = false;
    $q.notify({ type: 'positive', message: 'Mensagem agendada' });
    status.value = 'PENDING';
    load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
function cancel(m) {
  $q.dialog({ title: 'Cancelar agendamento', message: 'Esta mensagem não será enviada.', cancel: true }).onOk(async () => {
    try {
      await api.post(`/scheduled-messages/${m.id}/cancel`);
      load();
    } catch (e) {
      $q.notify({ type: 'negative', message: errorMessage(e) });
    }
  });
}
onMounted(load);
</script>

<style scoped>
.msg { white-space: pre-wrap; max-width: 480px; }
</style>
