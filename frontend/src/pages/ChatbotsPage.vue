<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Chatbots</h2>
        <div class="wb-muted">Respostas automáticas e menus para as conversas novas. Ligue um chatbot a uma conexão em Conexões.</div>
      </div>
      <q-btn color="primary" unelevated icon="add" label="Novo chatbot" @click="openEditor()" />
    </div>

    <div v-if="!loading && !flows.length" class="text-center q-pa-xl wb-muted">
      <q-icon name="smart_toy" size="48px" color="grey-5" />
      <div class="q-mt-sm">Nenhum chatbot ainda. Crie o primeiro — já vem com um modelo pronto para editar.</div>
    </div>

    <div class="row q-col-gutter-md">
      <div v-for="f in flows" :key="f.id" class="col-12 col-sm-6 col-lg-4">
        <q-card class="wb-card">
          <q-card-section class="row items-center no-wrap">
            <q-avatar :color="f.isActive ? 'primary' : 'grey-5'" text-color="white" icon="smart_toy" />
            <div class="q-ml-md col">
              <div class="text-subtitle1 text-weight-bold ellipsis">{{ f.name }}</div>
              <div class="text-caption wb-muted">{{ f.nodes.length }} etapa(s) · {{ f.isActive ? 'Ativo' : 'Pausado' }}</div>
              <div class="text-caption">
                <span v-if="f.connections.length">Em uso: {{ f.connections.map((c) => c.name).join(', ') }}</span>
                <span v-else class="wb-muted">Não está ligado a nenhuma conexão</span>
              </div>
            </div>
          </q-card-section>
          <q-card-actions class="q-px-md q-pb-md">
            <q-btn color="primary" unelevated icon="edit" label="Editar" @click="openEditor(f)" />
            <q-space />
            <q-btn flat round dense icon="delete" color="negative" aria-label="Excluir" @click="remove(f)" />
          </q-card-actions>
        </q-card>
      </div>
    </div>

    <!-- Editor -->
    <q-dialog v-model="editor" maximized persistent transition-show="slide-up" transition-hide="slide-down">
      <q-card class="column no-wrap" style="background: #f4f5fb">
        <q-toolbar class="bg-white" style="border-bottom: 1px solid #e6e8f0">
          <q-btn flat round icon="close" aria-label="Fechar editor" v-close-popup />
          <q-toolbar-title class="text-weight-bold">{{ form.id ? 'Editar chatbot' : 'Novo chatbot' }}</q-toolbar-title>
          <q-toggle v-model="form.isActive" :label="form.isActive ? 'Ativo' : 'Pausado'" color="positive" class="q-mr-md" />
          <q-btn color="primary" unelevated icon="save" label="Salvar" :loading="saving" @click="save" />
        </q-toolbar>

        <div class="col scroll q-pa-md">
          <div class="editor-wrap">
            <q-banner v-if="error" class="bg-red-1 text-negative rounded-borders q-mb-md">{{ error }}</q-banner>
            <q-card class="wb-card q-mb-md">
              <q-card-section class="row q-col-gutter-md">
                <q-input v-model="form.name" class="col-12 col-md-6" label="Nome do chatbot" outlined />
                <q-select v-model="form.startNodeId" class="col-12 col-md-6" :options="nodeOptions" emit-value map-options
                  label="Começa pela etapa" outlined />
              </q-card-section>
            </q-card>

            <q-card v-for="(n, i) in form.nodes" :key="n._k" class="wb-card q-mb-md">
              <q-card-section class="row items-center no-wrap q-pb-none">
                <q-avatar size="32px" :color="typeInfo[n.type].color" text-color="white" :icon="typeInfo[n.type].icon" />
                <q-input v-model="n.id" dense borderless class="q-ml-sm text-weight-bold col" :input-style="{ fontWeight: 700 }"
                  aria-label="Nome da etapa" @update:model-value="(v) => renameNode(n, v)" />
                <q-chip v-if="form.startNodeId === n.id" dense color="green-1" text-color="positive" icon="flag">Início</q-chip>
                <q-select v-model="n.type" :options="typeOptions" emit-value map-options dense outlined style="width: 170px"
                  @update:model-value="() => resetType(n)" />
                <q-btn flat round dense icon="delete" color="negative" class="q-ml-xs" aria-label="Remover etapa" @click="removeNode(i)" />
              </q-card-section>

              <q-card-section class="q-gutter-md">
                <q-input v-if="n.type !== 'transfer' && n.type !== 'close'" v-model="n.text" type="textarea" autogrow outlined
                  :label="n.type === 'menu' ? 'Pergunta do menu' : 'Mensagem'" />
                <q-input v-else v-model="n.text" type="textarea" autogrow outlined label="Mensagem antes (opcional)" />

                <q-select v-if="n.type === 'message'" v-model="n.next" :options="nextOptions(n)" emit-value map-options outlined
                  label="Depois, ir para" />

                <template v-if="n.type === 'menu'">
                  <div class="text-caption wb-muted">Opções (o cliente responde com o número ou o nome)</div>
                  <div v-for="(o, j) in n.options" :key="j" class="row q-col-gutter-sm items-center">
                    <q-input v-model="o.key" dense outlined class="col-2" label="Nº" />
                    <q-input v-model="o.label" dense outlined class="col" label="Texto da opção" />
                    <q-select v-model="o.next" :options="nextOptions(n, false)" emit-value map-options dense outlined class="col-4" label="Vai para" />
                    <div class="col-auto"><q-btn flat round dense icon="remove_circle_outline" aria-label="Remover opção" @click="n.options.splice(j, 1)" /></div>
                  </div>
                  <q-btn flat dense no-caps icon="add" color="primary" label="Adicionar opção" @click="addOption(n)" />
                </template>

                <div v-if="n.type === 'transfer'" class="row q-col-gutter-md">
                  <q-select v-model="n.queueId" :options="queueOptions" emit-value map-options clearable outlined class="col-12 col-md-6" label="Fila" />
                  <q-select v-model="n.userId" :options="userOptions" emit-value map-options clearable outlined class="col-12 col-md-6"
                    label="Atendente (opcional)" hint="Sem atendente, a conversa espera na fila" />
                </div>
              </q-card-section>
            </q-card>

            <div class="row q-gutter-sm">
              <q-btn v-for="t in typeOptions" :key="t.value" outline color="primary" no-caps :icon="typeInfo[t.value].icon" :label="`+ ${t.label}`"
                @click="addNode(t.value)" />
            </div>
          </div>
        </div>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';

const $q = useQuasar();
const flows = ref([]);
const loading = ref(true);
const saving = ref(false);
const editor = ref(false);
const error = ref('');
const form = ref({ nodes: [] });
const queueOptions = ref([]);
const userOptions = ref([]);
let seq = 0;

const typeInfo = {
  message: { label: 'Mensagem', icon: 'chat', color: 'primary' },
  menu: { label: 'Menu de opções', icon: 'list', color: 'teal' },
  transfer: { label: 'Transferir', icon: 'support_agent', color: 'orange-8' },
  close: { label: 'Encerrar', icon: 'task_alt', color: 'grey-7' },
};
const typeOptions = Object.entries(typeInfo).map(([value, t]) => ({ value, label: t.label }));
const nodeOptions = computed(() => form.value.nodes.map((n) => ({ value: n.id, label: `${n.id} (${typeInfo[n.type].label})` })));
function nextOptions(n, allowEnd = true) {
  const opts = form.value.nodes.filter((x) => x !== n || n.type === 'menu').map((x) => ({ value: x.id, label: `${x.id} (${typeInfo[x.type].label})` }));
  return allowEnd ? [{ value: null, label: 'Fim — passar para um atendente' }, ...opts] : opts;
}
const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });

/** Modelo inicial para quem cria o primeiro chatbot. */
function template() {
  return {
    name: 'Atendimento inicial',
    isActive: true,
    startNodeId: 'boas-vindas',
    nodes: [
      { id: 'boas-vindas', type: 'message', text: 'Olá! 👋 Obrigado por falar com a gente.', next: 'menu' },
      {
        id: 'menu', type: 'menu', text: 'Sobre o que você quer falar?',
        options: [
          { key: '1', label: 'Comprar', next: 'humano' },
          { key: '2', label: 'Suporte', next: 'humano' },
          { key: '3', label: 'Encerrar', next: 'tchau' },
        ],
      },
      { id: 'humano', type: 'transfer', text: 'Certo! Um atendente vai falar com você em instantes.', queueId: null, userId: null },
      { id: 'tchau', type: 'close', text: 'Tudo bem! Quando precisar é só chamar. 😊' },
    ],
  };
}

async function load() {
  try {
    flows.value = (await api.get('/chat-flows')).data;
  } catch (e) {
    fail(e);
  } finally {
    loading.value = false;
  }
}

async function openEditor(f) {
  error.value = '';
  const base = f ? JSON.parse(JSON.stringify(f)) : template();
  base.nodes = base.nodes.map((n) => ({ _k: ++seq, text: '', ...n, ...(n.type === 'menu' ? { options: n.options || [] } : {}) }));
  form.value = base;
  lastIds = new Map(base.nodes.map((n) => [n._k, n.id]));
  editor.value = true;
  try {
    const [q, u] = await Promise.all([api.get('/queues'), api.get('/users/directory')]);
    queueOptions.value = q.data.map((x) => ({ value: x.id, label: x.name }));
    userOptions.value = u.data.map((x) => ({ value: x.id, label: x.name }));
  } catch (e) {
    fail(e);
  }
}

function uniqueId(base) {
  let id = base;
  let i = 2;
  while (form.value.nodes.some((n) => n.id === id)) id = `${base}-${i++}`;
  return id;
}
function addNode(type) {
  const n = { _k: ++seq, id: uniqueId(type === 'menu' ? 'menu' : type === 'message' ? 'mensagem' : type === 'transfer' ? 'transferir' : 'encerrar'), type, text: '' };
  resetType(n);
  lastIds.set(n._k, n.id);
  form.value.nodes.push(n);
}
function resetType(n) {
  if (n.type === 'menu') n.options = n.options?.length ? n.options : [{ key: '1', label: '', next: null }];
  if (n.type === 'message' && n.next === undefined) n.next = null;
  if (n.type === 'transfer') {
    n.queueId ??= null;
    n.userId ??= null;
  }
}
function addOption(n) {
  n.options.push({ key: String(n.options.length + 1), label: '', next: null });
}
// Renomear uma etapa atualiza quem aponta para ela.
let lastIds = new Map();
function renameNode(n, v) {
  const old = lastIds.get(n._k) ?? null;
  lastIds.set(n._k, v);
  if (!old || old === v) return;
  for (const x of form.value.nodes) {
    if (x.next === old) x.next = v;
    for (const o of x.options || []) if (o.next === old) o.next = v;
  }
  if (form.value.startNodeId === old) form.value.startNodeId = v;
}
function removeNode(i) {
  const [n] = form.value.nodes.splice(i, 1);
  for (const x of form.value.nodes) {
    if (x.next === n.id) x.next = null;
    for (const o of x.options || []) if (o.next === n.id) o.next = null;
  }
  if (form.value.startNodeId === n.id) form.value.startNodeId = form.value.nodes[0]?.id ?? '';
}

/** Monta o fluxo no formato da API (só os campos de cada tipo). */
function payload() {
  const clean = (s) => (s || '').trim();
  return {
    name: clean(form.value.name),
    isActive: form.value.isActive,
    startNodeId: form.value.startNodeId,
    nodes: form.value.nodes.map((n) => {
      const id = clean(n.id);
      if (n.type === 'message') return { id, type: 'message', text: clean(n.text), next: n.next || null };
      if (n.type === 'menu') return { id, type: 'menu', text: clean(n.text), options: n.options.map((o) => ({ key: clean(o.key), label: clean(o.label), next: o.next })) };
      if (n.type === 'transfer') return { id, type: 'transfer', ...(clean(n.text) ? { text: clean(n.text) } : {}), queueId: n.queueId || null, userId: n.userId || null };
      return { id, type: 'close', ...(clean(n.text) ? { text: clean(n.text) } : {}) };
    }),
  };
}

async function save() {
  saving.value = true;
  error.value = '';
  try {
    const body = payload();
    if (form.value.id) await api.put(`/chat-flows/${form.value.id}`, body);
    else await api.post('/chat-flows', body);
    editor.value = false;
    $q.notify({ type: 'positive', message: 'Chatbot salvo' });
    load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

function remove(f) {
  $q.dialog({
    title: 'Excluir chatbot',
    message: `Excluir "${f.name}"? As conversas que estão com ele passam para atendimento humano.`,
    cancel: true,
    persistent: true,
  }).onOk(async () => {
    try {
      await api.delete(`/chat-flows/${f.id}`);
      load();
    } catch (e) {
      fail(e);
    }
  });
}

onMounted(load);
</script>

<style scoped>
.editor-wrap { max-width: 860px; margin: 0 auto; }
</style>
