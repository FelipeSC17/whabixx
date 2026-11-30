<template>
  <q-page padding>
    <div class="row items-center q-mb-md q-col-gutter-sm">
      <div class="col-12 col-md">
        <h2 class="wb-page-title">Templates WhatsApp</h2>
        <div class="wb-muted">Modelos aprovados pela Meta. No WhatsApp Oficial, depois de 24 horas sem mensagem do cliente, só dá para falar com ele usando um modelo.</div>
      </div>
      <div class="col-auto">
        <q-select v-model="connectionId" :options="connOptions" emit-value map-options outlined dense label="Número oficial" style="min-width: 220px" @update:model-value="load" />
      </div>
      <div class="col-auto"><q-btn outline color="primary" icon="sync" label="Buscar na Meta" :disable="!connectionId" :loading="syncing" @click="sync" /></div>
      <div class="col-auto"><q-btn unelevated color="primary" icon="add" label="Novo modelo" :disable="!connectionId" @click="openForm" /></div>
    </div>

    <q-banner v-if="loaded && !conns.length" rounded class="bg-indigo-1 text-indigo-10">
      Nenhum número do WhatsApp Oficial conectado. Conecte em Cadastros → Canais → Nova conexão → WhatsApp Oficial.
    </q-banner>

    <div class="row q-col-gutter-md">
      <div v-for="t in rows" :key="t.id" class="col-12 col-md-6">
        <q-card class="wb-card full-height">
          <q-card-section>
            <div class="row items-center no-wrap q-gutter-sm">
              <div class="col text-subtitle1 text-weight-bold ellipsis">{{ t.name }}</div>
              <q-badge outline color="grey-7" :label="categoryName[t.category] ?? t.category" />
              <q-badge :color="statusInfo(t.status).color" :label="statusInfo(t.status).label" />
            </div>
            <div class="text-caption wb-muted">{{ t.language }}</div>
            <div class="bubble q-mt-sm">{{ bodyOf(t) }}</div>
            <div v-if="footerOf(t)" class="text-caption wb-muted q-mt-xs">{{ footerOf(t) }}</div>
          </q-card-section>
          <q-card-actions align="right">
            <q-btn flat dense no-caps icon="delete" color="negative" label="Excluir" @click="remove(t)" />
          </q-card-actions>
        </q-card>
      </div>
    </div>
    <div v-if="loaded && conns.length && !rows.length" class="text-center q-pa-xl wb-muted">Nenhum modelo. Clique em “Buscar na Meta” ou crie um novo.</div>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 600px; max-width: 95vw">
        <q-card-section class="text-h6">Novo modelo</q-card-section>
        <q-card-section class="q-gutter-md">
          <q-input v-model="form.name" outlined label="Nome interno" hint="Só letras minúsculas, números e _ (ex.: lembrete_pagamento)" @update:model-value="(v) => (form.name = (v || '').toLowerCase().replace(/[^a-z0-9_]/g, '_'))" />
          <div class="row q-col-gutter-sm">
            <q-select v-model="form.category" :options="categories" emit-value map-options outlined dense label="Categoria" class="col-12 col-sm-7" />
            <q-select v-model="form.language" :options="['pt_BR', 'en_US', 'es']" outlined dense label="Idioma" class="col-12 col-sm-5" />
          </div>
          <q-input v-model="form.body" type="textarea" autogrow outlined label="Texto" hint="Use {{1}}, {{2}}... para partes que mudam (ex.: Olá {{1}}, seu pedido {{2}} saiu para entrega)" />
          <div v-if="varCount" class="row q-col-gutter-sm">
            <q-input v-for="n in varCount" :key="n" v-model="form.examples[n - 1]" outlined dense :label="`Exemplo para {{${n}}}`" class="col-12 col-sm-6" />
          </div>
          <q-input v-model="form.footer" outlined dense label="Rodapé (opcional)" maxlength="60" />
          <div class="text-caption wb-muted">A Meta analisa o modelo — normalmente leva de minutos a algumas horas. Use “Buscar na Meta” para ver a aprovação.</div>
          <q-banner v-if="error" dense class="bg-red-1 text-negative rounded-borders">{{ error }}</q-banner>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancelar" v-close-popup />
          <q-btn color="primary" unelevated label="Enviar para aprovação" :loading="saving" :disable="!form.name || !form.body" @click="save" />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';

const $q = useQuasar();
const conns = ref([]);
const connectionId = ref(null);
const rows = ref([]);
const loaded = ref(false);
const syncing = ref(false);
const dialog = ref(false);
const saving = ref(false);
const error = ref('');
const form = ref({ examples: [] });
const connOptions = computed(() => conns.value.map((c) => ({ value: c.id, label: c.name })));
const categories = [
  { value: 'UTILITY', label: 'Utilidade (pedido, entrega, pagamento)' },
  { value: 'MARKETING', label: 'Marketing (promoções, novidades)' },
  { value: 'AUTHENTICATION', label: 'Código de acesso' },
];
const categoryName = { UTILITY: 'Utilidade', MARKETING: 'Marketing', AUTHENTICATION: 'Código' };
const statusInfo = (s) =>
  ({ APPROVED: { label: 'Aprovado', color: 'positive' }, PENDING: { label: 'Em análise', color: 'orange-8' }, REJECTED: { label: 'Recusado', color: 'negative' }, PAUSED: { label: 'Pausado', color: 'grey-7' } })[s] ?? { label: s, color: 'grey-7' };
const bodyOf = (t) => (t.components || []).find((c) => c.type === 'BODY')?.text ?? '';
const footerOf = (t) => (t.components || []).find((c) => c.type === 'FOOTER')?.text ?? '';
const varCount = computed(() => {
  const nums = [...(form.value.body || '').matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
  return nums.length ? Math.max(...nums) : 0;
});
const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });

async function load() {
  if (!connectionId.value) return;
  try {
    rows.value = (await api.get('/templates', { params: { connectionId: connectionId.value } })).data;
  } catch (e) {
    fail(e);
  }
}
async function sync() {
  syncing.value = true;
  try {
    const { data } = await api.post('/templates/sync', { connectionId: connectionId.value });
    $q.notify({ type: 'positive', message: `${data.synced} modelo(s) atualizados` });
    load();
  } catch (e) {
    fail(e);
  } finally {
    syncing.value = false;
  }
}
function openForm() {
  error.value = '';
  form.value = { name: '', category: 'UTILITY', language: 'pt_BR', body: '', examples: [], footer: '' };
  dialog.value = true;
}
async function save() {
  saving.value = true;
  error.value = '';
  const f = form.value;
  try {
    await api.post('/templates', { connectionId: connectionId.value, name: f.name, category: f.category, language: f.language, body: f.body, examples: f.examples.slice(0, varCount.value).map((x) => (x || '').trim()), footer: f.footer || undefined });
    dialog.value = false;
    $q.notify({ type: 'positive', message: 'Modelo enviado para a Meta aprovar' });
    load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
function remove(t) {
  $q.dialog({ title: 'Excluir modelo', message: `Excluir "${t.name}" também na Meta?`, cancel: true }).onOk(async () => {
    await api.delete(`/templates/${t.id}`).catch(fail);
    load();
  });
}
onMounted(async () => {
  try {
    conns.value = (await api.get('/connections')).data.filter((c) => c.provider === 'WHATSAPP_CLOUD');
    connectionId.value = conns.value[0]?.id ?? null;
    await load();
  } catch (e) {
    fail(e);
  } finally {
    loaded.value = true;
  }
});
</script>

<style scoped>
.bubble { background: #e8f7ee; color: #1d3b2a; border-radius: 4px 14px 14px 14px; padding: 10px 12px; white-space: pre-wrap; }
</style>
