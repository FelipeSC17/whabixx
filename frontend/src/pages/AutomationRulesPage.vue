<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Regras de automação</h2>
        <div class="wb-muted">Quando a mensagem do cliente tiver certas palavras, o Whabixx age sozinho</div>
      </div>
      <q-btn flat no-caps icon="history" label="Histórico" to="/automacao-historico" class="q-mr-sm" />
      <q-btn color="primary" unelevated icon="add" label="Nova regra" @click="openForm()" />
    </div>

    <div v-if="!loading && !rows.length" class="text-center q-pa-xl wb-muted">
      Nenhuma regra. Exemplo: quando aparecer "boleto" ou "segunda via", etiquetar como Cobrança e mandar para a fila Financeiro.
    </div>
    <q-card v-for="r in rows" :key="r.id" class="wb-card q-mb-sm">
      <q-card-section class="row items-center no-wrap">
        <q-toggle :model-value="r.isActive" color="positive" :aria-label="r.isActive ? 'Desativar' : 'Ativar'" @update:model-value="(v) => quick(r, { isActive: v })" />
        <div class="col q-ml-sm">
          <div class="text-weight-bold">{{ r.name }} <q-badge v-if="r.priority" outline color="grey-7" :label="`prioridade ${r.priority}`" /></div>
          <div class="text-caption">
            Se tiver <b>{{ r.matchMode === 'all' ? 'todas' : 'qualquer uma' }}</b> de:
            <q-chip v-for="k in r.keywords" :key="k" dense size="sm">{{ k }}</q-chip>
            <span v-if="r.onlyNewTicket" class="wb-muted">· só na primeira mensagem</span>
          </div>
          <div class="text-caption wb-muted">→ {{ describe(r.actions) }} · disparou {{ r._count.logs }}×</div>
        </div>
        <q-btn flat round dense icon="edit" aria-label="Editar" @click="openForm(r)" />
        <q-btn flat round dense icon="delete" color="negative" aria-label="Excluir" @click="remove(r)" />
      </q-card-section>
    </q-card>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 560px; max-width: 95vw">
        <q-card-section class="text-h6">{{ form.id ? 'Editar regra' : 'Nova regra' }}</q-card-section>
        <q-card-section class="q-gutter-md">
          <q-input v-model="form.name" label="Nome da regra" outlined />
          <q-select v-model="form.keywords" label="Palavras-chave" outlined use-input use-chips multiple hide-dropdown-icon
            new-value-mode="add-unique" input-debounce="0" hint="Digite e tecle Enter. Acento e maiúscula não importam." />
          <div class="row items-center q-gutter-md">
            <q-option-group v-model="form.matchMode" inline :options="[{ label: 'Qualquer palavra', value: 'any' }, { label: 'Todas as palavras', value: 'all' }]" />
          </div>
          <q-separator />
          <div class="text-subtitle2">O que fazer</div>
          <q-select v-model="form.actions.tagIds" :options="tagOptions" emit-value map-options multiple use-chips outlined clearable label="Etiquetar o contato" />
          <q-select v-model="form.actions.queueId" :options="queueOptions" emit-value map-options outlined clearable label="Mandar para a fila" />
          <q-input v-model="form.actions.reply" type="textarea" autogrow outlined label="Responder automaticamente (opcional)" />
          <q-toggle v-model="form.actions.close" label="Encerrar o atendimento" />
          <q-separator />
          <div class="row q-col-gutter-md items-center">
            <q-input v-model.number="form.priority" type="number" min="0" dense outlined label="Prioridade (maior roda antes)" class="col-6" />
            <div class="col-6 column">
              <q-toggle v-model="form.onlyNewTicket" label="Só na primeira mensagem" dense />
              <q-toggle v-model="form.stopProcessing" label="Parar aqui (não rodar as próximas)" dense />
            </div>
          </div>
          <div class="text-caption wb-muted">Em conversas já com um atendente, a regra só etiqueta — não muda fila nem responde.</div>
          <q-banner v-if="error" dense class="bg-red-1 text-negative rounded-borders">{{ error }}</q-banner>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancelar" v-close-popup />
          <q-btn color="primary" unelevated label="Salvar" :loading="saving" @click="save" />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';

const $q = useQuasar();
const rows = ref([]);
const loading = ref(true);
const saving = ref(false);
const dialog = ref(false);
const error = ref('');
const form = ref({});
const tagOptions = ref([]);
const queueOptions = ref([]);
const tagName = (id) => tagOptions.value.find((t) => t.value === id)?.label;
const queueName = (id) => queueOptions.value.find((q) => q.value === id)?.label;
const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });

function describe(a) {
  const parts = [];
  if (a.tagIds?.length) parts.push(`etiquetar ${a.tagIds.map(tagName).filter(Boolean).join(', ')}`);
  if (a.queueId) parts.push(`fila ${queueName(a.queueId) || '?'}`);
  if (a.reply) parts.push('responder');
  if (a.close) parts.push('encerrar');
  return parts.join(' · ');
}

async function load() {
  try {
    const [r, t, q] = await Promise.all([api.get('/automation-rules'), api.get('/tags'), api.get('/queues')]);
    rows.value = r.data;
    tagOptions.value = t.data.map((x) => ({ value: x.id, label: x.name }));
    queueOptions.value = q.data.map((x) => ({ value: x.id, label: x.name }));
  } catch (e) {
    fail(e);
  } finally {
    loading.value = false;
  }
}

function openForm(r) {
  error.value = '';
  form.value = r
    ? JSON.parse(JSON.stringify({ ...r, actions: { tagIds: [], queueId: null, reply: '', close: false, ...r.actions } }))
    : { name: '', keywords: [], matchMode: 'any', onlyNewTicket: false, priority: 0, stopProcessing: false, isActive: true, actions: { tagIds: [], queueId: null, reply: '', close: false } };
  dialog.value = true;
}

async function save() {
  saving.value = true;
  error.value = '';
  try {
    const f = form.value;
    const actions = {
      ...(f.actions.tagIds?.length ? { tagIds: f.actions.tagIds } : {}),
      ...(f.actions.queueId ? { queueId: f.actions.queueId } : {}),
      ...(f.actions.reply?.trim() ? { reply: f.actions.reply.trim() } : {}),
      ...(f.actions.close ? { close: true } : {}),
    };
    const body = { name: f.name, keywords: f.keywords, matchMode: f.matchMode, onlyNewTicket: f.onlyNewTicket, priority: Number(f.priority) || 0, stopProcessing: f.stopProcessing, isActive: f.isActive, actions };
    if (f.id) await api.put(`/automation-rules/${f.id}`, body);
    else await api.post('/automation-rules', body);
    dialog.value = false;
    load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

async function quick(r, data) {
  try {
    Object.assign(r, (await api.put(`/automation-rules/${r.id}`, data)).data);
  } catch (e) {
    fail(e);
  }
}

function remove(r) {
  $q.dialog({ title: 'Excluir regra', message: `Excluir "${r.name}" e o histórico dela?`, cancel: true }).onOk(async () => {
    try {
      await api.delete(`/automation-rules/${r.id}`);
      load();
    } catch (e) {
      fail(e);
    }
  });
}

onMounted(load);
</script>
