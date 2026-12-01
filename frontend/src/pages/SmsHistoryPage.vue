<template>
  <q-page padding>
    <div class="row items-center q-mb-md q-col-gutter-sm">
      <div class="col-12 col-md">
        <h2 class="wb-page-title">SMS</h2>
        <div class="wb-muted">Envie SMS e veja o que já foi enviado. Saldo: <b>{{ balance ?? '…' }}</b> créditos.</div>
      </div>
      <div class="col-auto"><q-btn unelevated color="primary" icon="sms" label="Enviar SMS" @click="openSend" /></div>
    </div>
    <q-card class="wb-card">
      <q-table :rows="rows" :columns="columns" row-key="id" flat :loading="loading" no-data-label="Nenhum SMS enviado" :pagination="{ rowsPerPage: 25 }">
        <template #body-cell-status="p">
          <q-td :props="p">
            <q-badge :color="p.value === 'SENT' ? 'positive' : 'negative'" :label="p.value === 'SENT' ? 'Enviado' : 'Falhou'" />
            <div v-if="p.row.error" class="text-caption text-negative">{{ p.row.error }}</div>
          </q-td>
        </template>
        <template #body-cell-body="p"><q-td :props="p" class="msg">{{ p.value }}</q-td></template>
      </q-table>
    </q-card>

    <q-dialog v-model="dialog">
      <q-card class="wb-card" style="width: 460px; max-width: 95vw">
        <q-card-section class="text-h6">Enviar SMS</q-card-section>
        <q-card-section class="q-gutter-md">
          <q-btn-toggle v-model="mode" no-caps unelevated toggle-color="primary" color="white" text-color="grey-8" class="toggle"
            :options="[{ value: 'contact', label: 'Contato' }, { value: 'number', label: 'Número' }]" />
          <ContactSelect v-if="mode === 'contact'" v-model="form.contactId" />
          <q-input v-else v-model="form.to" outlined label="Celular com DDD" type="tel" mask="(##) #####-####" unmasked-value />
          <q-input v-model="form.body" type="textarea" autogrow outlined label="Mensagem" maxlength="1600" counter />
          <q-btn v-if="hasAccents" flat dense no-caps size="sm" color="primary" icon="spellcheck" label="Tirar acentos (gasta menos créditos)" @click="stripAccents" />
          <div class="text-caption" :class="segments > (balance ?? 0) ? 'text-negative' : 'wb-muted'">
            Vai usar {{ segments }} crédito{{ segments === 1 ? '' : 's' }}{{ segments > (balance ?? 0) ? ' — saldo insuficiente' : '' }}.
          </div>
          <q-banner v-if="error" dense class="bg-red-1 text-negative rounded-borders">{{ error }}</q-banner>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancelar" v-close-popup />
          <q-btn unelevated color="primary" icon="send" label="Enviar" :loading="sending" :disable="!form.body.trim() || (mode === 'contact' ? !form.contactId : !form.to)" @click="send" />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import ContactSelect from '@/components/ContactSelect.vue';
import { fmtDateTime } from '@/utils/dates';

const $q = useQuasar();
const rows = ref([]);
const balance = ref(null);
const loading = ref(false);
const dialog = ref(false);
const sending = ref(false);
const error = ref('');
const mode = ref('contact');
const form = ref({ contactId: null, to: '', body: '' });
const segments = ref(0);
// Letras acentuadas e emoji fazem o SMS caber só 70 caracteres por crédito.
const hasAccents = computed(() => /[^\u0000-\u007F]/.test(form.value.body));
const stripAccents = () => (form.value.body = form.value.body.normalize('NFD').replace(/[̀-ͯ]/g, ''));
const columns = [
  { name: 'createdAt', label: 'Quando', field: 'createdAt', format: (v) => fmtDateTime(v), align: 'left', sortable: true },
  { name: 'to', label: 'Para', field: (r) => `+${r.to}`, align: 'left' },
  { name: 'body', label: 'Mensagem', field: 'body', align: 'left' },
  { name: 'segments', label: 'Créditos', field: 'segments', align: 'right' },
  { name: 'userName', label: 'Quem enviou', field: 'userName', align: 'left' },
  { name: 'status', label: 'Situação', field: 'status', align: 'left' },
];

async function load() {
  loading.value = true;
  try {
    const [h, s] = await Promise.all([api.get('/sms/messages'), api.get('/sms')]);
    rows.value = h.data.items;
    balance.value = s.data.balance;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loading.value = false;
  }
}
let t = null;
watch(
  () => form.value.body,
  (body) => {
    clearTimeout(t);
    t = setTimeout(async () => {
      segments.value = body ? (await api.post('/sms/preview', { body }).catch(() => ({ data: { segments: 0 } }))).data.segments : 0;
    }, 250);
  },
);
function openSend() {
  error.value = '';
  form.value = { contactId: null, to: '', body: '' };
  dialog.value = true;
}
async function send() {
  sending.value = true;
  error.value = '';
  try {
    const payload = mode.value === 'contact' ? { contactId: form.value.contactId, body: form.value.body } : { to: form.value.to, body: form.value.body };
    const { data } = await api.post('/sms/send', payload);
    balance.value = data.balance;
    dialog.value = false;
    $q.notify({ type: 'positive', message: 'SMS enviado' });
    load();
  } catch (e) {
    error.value = errorMessage(e);
    load();
  } finally {
    sending.value = false;
  }
}
onMounted(load);
</script>

<style scoped>
.msg { white-space: pre-wrap; max-width: 420px; }
.toggle { border: 1px solid #e2def0; border-radius: 10px; overflow: hidden; }
</style>
