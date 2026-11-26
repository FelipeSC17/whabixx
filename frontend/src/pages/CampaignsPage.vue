<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Campanhas</h2>
        <div class="wb-muted">Envie uma mensagem para muitos contatos, com intervalo entre envios para proteger o número</div>
      </div>
      <q-btn color="primary" unelevated icon="campaign" label="Nova campanha" @click="openForm" />
    </div>

    <q-banner class="bg-orange-1 text-orange-10 rounded-borders q-mb-md" dense>
      <template #avatar><q-icon name="warning" /></template>
      Envie só para quem já é seu cliente ou pediu para receber. Disparos para desconhecidos e intervalos curtos aumentam o risco de bloqueio do número pelo WhatsApp.
    </q-banner>

    <div v-if="!loading && !rows.length" class="text-center q-pa-xl wb-muted">Nenhuma campanha ainda.</div>
    <q-card v-for="c in rows" :key="c.id" class="wb-card q-mb-sm">
      <q-card-section class="row items-center no-wrap q-col-gutter-md">
        <div class="col">
          <div class="row items-center q-gutter-sm">
            <div class="text-subtitle1 text-weight-bold">{{ c.name }}</div>
            <q-badge :color="statusInfo[c.status].color" :label="statusInfo[c.status].label" />
          </div>
          <div class="text-caption wb-muted ellipsis" style="max-width: 640px">"{{ c.message }}"</div>
          <div class="text-caption wb-muted">
            {{ c.connection?.name }} · intervalo {{ c.delayMinSec }}–{{ c.delayMaxSec }}s
            <span v-if="c.startAt"> · início {{ fmt(c.startAt) }}</span>
          </div>
          <q-linear-progress :value="c.total ? (c.sent + c.failed) / c.total : 0" rounded size="8px" color="positive" class="q-mt-sm" />
          <div class="text-caption q-mt-xs">{{ c.sent }} enviados · {{ c.failed }} com falha · {{ c.pending }} na fila · total {{ c.total }}</div>
        </div>
        <div class="col-auto row q-gutter-xs">
          <q-btn v-if="c.status === 'DRAFT' || c.status === 'PAUSED'" color="primary" unelevated icon="play_arrow"
            :label="c.status === 'DRAFT' ? 'Iniciar' : 'Retomar'" :loading="busy === c.id" @click="act(c, 'start')" />
          <q-btn v-if="c.status === 'RUNNING'" outline color="warning" icon="pause" label="Pausar" :loading="busy === c.id" @click="act(c, 'pause')" />
          <q-btn flat round dense icon="list" aria-label="Ver contatos" @click="openDetail(c)" />
          <q-btn v-if="['DRAFT', 'RUNNING', 'PAUSED'].includes(c.status)" flat round dense icon="block" color="negative" aria-label="Cancelar" @click="cancel(c)" />
          <q-btn v-else-if="auth.can('ADMIN')" flat round dense icon="delete" color="negative" aria-label="Excluir" @click="remove(c)" />
        </div>
      </q-card-section>
    </q-card>

    <!-- Nova campanha -->
    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 600px; max-width: 95vw">
        <q-card-section class="text-h6">Nova campanha</q-card-section>
        <q-card-section class="q-gutter-md">
          <q-input v-model="form.name" label="Nome (só para você)" outlined />
          <q-select v-model="form.connectionId" :options="connOptions" emit-value map-options outlined label="Enviar pela conexão" />
          <q-input v-model="form.message" type="textarea" autogrow outlined label="Mensagem" :input-style="{ minHeight: '90px' }"
            hint="Use {{primeiro_nome}} ou {{nome}} para personalizar" />
          <div v-if="form.message" class="preview text-body2"><span class="text-caption wb-muted">Exemplo:</span><br />{{ example }}</div>
          <q-select v-model="form.tagIds" :options="tagOptions" emit-value map-options multiple use-chips outlined
            label="Para quem: contatos com as etiquetas" />
          <div class="row q-col-gutter-md">
            <q-input v-model.number="form.delayMinSec" type="number" min="5" outlined dense label="Intervalo mínimo (s)" class="col-6" />
            <q-input v-model.number="form.delayMaxSec" type="number" min="5" outlined dense label="Intervalo máximo (s)" class="col-6" />
          </div>
          <q-input v-model="form.startAt" type="datetime-local" outlined dense stack-label label="Começar em (opcional)" hint="Vazio = começa quando você clicar em Iniciar" />
          <q-banner v-if="error" dense class="bg-red-1 text-negative rounded-borders">{{ error }}</q-banner>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancelar" v-close-popup />
          <q-btn color="primary" unelevated label="Criar campanha" :loading="saving" @click="save" />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <!-- Detalhe -->
    <q-dialog v-model="detailDialog">
      <q-card class="wb-card" style="width: 640px; max-width: 95vw">
        <q-card-section class="text-h6">{{ detail?.name }}</q-card-section>
        <q-table :rows="detail?.contacts || []" :columns="detailColumns" row-key="id" flat dense :pagination="{ rowsPerPage: 15 }">
          <template #body-cell-status="p">
            <q-td :props="p"><q-badge :color="sendColor[p.value]" :label="sendLabel[p.value]" /><div v-if="p.row.error" class="text-caption text-negative">{{ p.row.error }}</div></q-td>
          </template>
        </q-table>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { useAuth } from '@/stores/auth';
import { getSocket } from '@/socket';

const $q = useQuasar();
const auth = useAuth();
const rows = ref([]);
const loading = ref(true);
const saving = ref(false);
const busy = ref(null);
const dialog = ref(false);
const detailDialog = ref(false);
const detail = ref(null);
const error = ref('');
const form = ref({});
const connOptions = ref([]);
const tagOptions = ref([]);

const statusInfo = {
  DRAFT: { label: 'Rascunho', color: 'grey-7' },
  RUNNING: { label: 'Enviando', color: 'positive' },
  PAUSED: { label: 'Pausada', color: 'warning' },
  DONE: { label: 'Concluída', color: 'primary' },
  CANCELED: { label: 'Cancelada', color: 'negative' },
};
const sendLabel = { PENDING: 'Na fila', SENT: 'Enviada', FAILED: 'Falhou', CANCELED: 'Cancelada' };
const sendColor = { PENDING: 'grey-6', SENT: 'positive', FAILED: 'negative', CANCELED: 'grey-5' };
const detailColumns = [
  { name: 'name', label: 'Contato', field: (r) => r.contact.name, align: 'left' },
  { name: 'number', label: 'WhatsApp', field: (r) => `+${r.contact.number}`, align: 'left' },
  { name: 'status', label: 'Situação', field: 'status', align: 'left' },
];
const fmt = (d) => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const example = computed(() =>
  (form.value.message || '').replace(/\{\{\s*nome\s*\}\}/gi, 'Maria Silva').replace(/\{\{\s*primeiro_nome\s*\}\}/gi, 'Maria'),
);
const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });

async function load() {
  try {
    rows.value = (await api.get('/campaigns')).data;
  } catch (e) {
    fail(e);
  } finally {
    loading.value = false;
  }
}

async function openForm() {
  error.value = '';
  form.value = { name: '', connectionId: null, message: 'Olá {{primeiro_nome}}! ', tagIds: [], delayMinSec: 20, delayMaxSec: 60, startAt: '' };
  dialog.value = true;
  try {
    const [c, t] = await Promise.all([api.get('/connections'), api.get('/tags')]);
    connOptions.value = c.data.map((x) => ({ value: x.id, label: `${x.name}${x.status === 'CONNECTED' ? '' : ' (desconectada)'}` }));
    form.value.connectionId = c.data.find((x) => x.status === 'CONNECTED')?.id ?? c.data[0]?.id ?? null;
    tagOptions.value = t.data.map((x) => ({ value: x.id, label: `${x.name} (${x._count?.contacts ?? 0})` }));
  } catch (e) {
    fail(e);
  }
}

async function save() {
  saving.value = true;
  error.value = '';
  try {
    const f = form.value;
    await api.post('/campaigns', {
      name: f.name, connectionId: f.connectionId, message: f.message, tagIds: f.tagIds,
      delayMinSec: Number(f.delayMinSec), delayMaxSec: Number(f.delayMaxSec),
      startAt: f.startAt ? new Date(f.startAt).toISOString() : null,
    });
    dialog.value = false;
    $q.notify({ type: 'positive', message: 'Campanha criada. Clique em Iniciar quando quiser começar.' });
    load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

async function act(c, action) {
  busy.value = c.id;
  try {
    Object.assign(c, (await api.post(`/campaigns/${c.id}/${action}`)).data);
  } catch (e) {
    fail(e);
  } finally {
    busy.value = null;
  }
}
function cancel(c) {
  $q.dialog({ title: 'Cancelar campanha', message: `Cancelar "${c.name}"? Quem ainda não recebeu não vai receber.`, cancel: true }).onOk(() => act(c, 'cancel'));
}
function remove(c) {
  $q.dialog({ title: 'Excluir campanha', message: `Excluir "${c.name}" e o relatório de envios?`, cancel: true }).onOk(async () => {
    try {
      await api.delete(`/campaigns/${c.id}`);
      load();
    } catch (e) {
      fail(e);
    }
  });
}
async function openDetail(c) {
  try {
    detail.value = (await api.get(`/campaigns/${c.id}`)).data;
    detailDialog.value = true;
  } catch (e) {
    fail(e);
  }
}

// Progresso ao vivo
let pending = null;
const refresh = () => {
  if (pending) return;
  pending = setTimeout(() => {
    pending = null;
    load();
  }, 1500);
};
const socket = getSocket();
onMounted(() => {
  load();
  socket.on('campaign:update', refresh);
});
onBeforeUnmount(() => {
  socket.off('campaign:update', refresh);
  clearTimeout(pending);
});
</script>

<style scoped>
.preview { background: #e5dcff; border-radius: 12px; padding: 8px 12px; white-space: pre-wrap; }
</style>
