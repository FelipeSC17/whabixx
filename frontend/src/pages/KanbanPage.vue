<template>
  <q-page padding class="column no-wrap kanban-page">
    <div class="q-mb-sm">
      <h2 class="wb-page-title">Kanban</h2>
      <div class="wb-muted">Arraste os cartões entre as etapas para acompanhar cada oportunidade</div>
    </div>
    <div class="row items-center q-mb-md q-col-gutter-sm">
      <div class="col-auto">
        <q-select v-model="pipelineId" :options="pipelineOptions" emit-value map-options outlined dense label="Funil" style="min-width: 180px" @update:model-value="loadDeals" />
      </div>
      <div class="col-auto">
        <q-select v-model="ownerId" :options="ownerOptions" emit-value map-options outlined dense clearable label="Responsável" style="min-width: 170px" @update:model-value="loadDeals" />
      </div>
      <div class="col-auto">
        <q-input v-model="search" outlined dense debounce="400" placeholder="Buscar" clearable @update:model-value="loadDeals">
          <template #prepend><q-icon name="search" /></template>
        </q-input>
      </div>
      <div class="col-auto">
        <q-btn color="primary" unelevated icon="add" label="Nova oportunidade" @click="openNew(stages[0])" :disable="!stages.length" />
      </div>
    </div>

    <div class="board row no-wrap q-gutter-md">
      <div
        v-for="st in stages"
        :key="st.id"
        class="column-wrap column no-wrap"
        :class="{ 'drop-target': overStage === st.id }"
        @dragover.prevent="overStage = st.id"
        @dragleave="overStage === st.id && (overStage = null)"
        @drop.prevent="dropOn(st, null)"
      >
        <div class="col-head row items-center no-wrap">
          <span class="dot q-mr-sm" :style="{ background: st.color }" aria-hidden="true" />
          <div class="col ellipsis text-weight-bold">
            {{ st.name }}
            <q-icon v-if="st.kind === 'WON'" name="emoji_events" color="positive" size="16px" />
            <q-icon v-if="st.kind === 'LOST'" name="block" color="grey-6" size="16px" />
          </div>
          <q-badge rounded color="grey-3" text-color="grey-9" :label="byStage(st.id).length" />
        </div>
        <div class="text-caption wb-muted q-px-sm q-pb-xs">{{ money(sum(st.id)) }}</div>
        <div class="cards col scroll q-px-xs">
          <q-card
            v-for="d in byStage(st.id)"
            :key="d.id"
            flat
            bordered
            class="deal q-mb-sm cursor-pointer"
            :class="{ dragging: dragId === d.id }"
            draggable="true"
            tabindex="0"
            @dragstart="dragId = d.id"
            @dragend="dragId = null; overStage = null"
            @drop.prevent.stop="dropOn(st, d)"
            @click="openDeal(d)"
            @keyup.enter="openDeal(d)"
          >
            <q-card-section class="q-pa-sm">
              <div class="text-weight-medium">{{ d.title }}</div>
              <div v-if="d.contact" class="text-caption wb-muted ellipsis"><q-icon name="person" size="14px" /> {{ d.contact.name }}</div>
              <div class="row items-center q-mt-xs">
                <div class="col text-weight-bold text-primary">{{ money(d.value) }}</div>
                <q-badge v-if="d._count?.tasks" outline color="orange-9" class="q-mr-xs"><q-icon name="task_alt" size="12px" class="q-mr-xs" />{{ d._count.tasks }}</q-badge>
                <q-avatar v-if="d.owner" size="22px" color="primary" text-color="white" class="text-caption">
                  {{ initials(d.owner.name) }}
                  <q-tooltip>{{ d.owner.name }}</q-tooltip>
                </q-avatar>
              </div>
            </q-card-section>
          </q-card>
          <q-btn flat dense no-caps icon="add" label="Adicionar" class="full-width text-grey-7" @click="openNew(st)" />
        </div>
      </div>
    </div>

    <!-- Oportunidade -->
    <q-dialog v-model="dialog">
      <q-card class="wb-card" style="width: 620px; max-width: 95vw">
        <q-card-section class="row items-center">
          <div class="text-h6 col">{{ form.id ? 'Oportunidade' : 'Nova oportunidade' }}</div>
          <q-btn v-if="form.id" flat round dense icon="delete" color="negative" aria-label="Excluir" @click="removeDeal" />
          <q-btn flat round dense icon="close" v-close-popup aria-label="Fechar" />
        </q-card-section>
        <q-card-section class="q-gutter-md q-pt-none">
          <q-input v-model="form.title" outlined label="Título" autofocus />
          <div class="row q-col-gutter-md">
            <q-input v-model.number="form.value" type="number" min="0" step="0.01" outlined label="Valor (R$)" class="col-6" />
            <q-select v-model="form.stageId" :options="stageOptions" emit-value map-options outlined label="Etapa" class="col-6" />
          </div>
          <ContactSelect v-model="form.contactId" :initial="form.contact" />
          <q-select v-model="form.ownerId" :options="userOptions" emit-value map-options clearable outlined label="Responsável" />
          <q-input v-model="form.notes" type="textarea" autogrow outlined label="Anotações" />
          <q-banner v-if="error" dense class="bg-red-1 text-negative rounded-borders">{{ error }}</q-banner>
        </q-card-section>

        <template v-if="form.id">
          <q-separator />
          <q-card-section>
            <div class="text-subtitle2 q-mb-sm">Tarefas</div>
            <div v-if="!tasks.length" class="wb-muted text-caption q-mb-sm">Nenhuma tarefa para esta oportunidade.</div>
            <q-item v-for="t in tasks" :key="t.id" dense class="q-px-none">
              <q-item-section side><q-checkbox :model-value="t.done" @update:model-value="toggleTask(t)" /></q-item-section>
              <q-item-section>
                <q-item-label :class="{ 'text-strike wb-muted': t.done }">{{ t.title }}</q-item-label>
                <q-item-label caption>{{ t.dueAt ? fmtDateTime(t.dueAt) : 'Sem prazo' }}<span v-if="t.assignee"> · {{ t.assignee.name }}</span></q-item-label>
              </q-item-section>
            </q-item>
            <div class="row q-gutter-sm items-center q-mt-xs">
              <q-input v-model="newTask.title" dense outlined placeholder="Nova tarefa (ex.: enviar proposta)" class="col" @keyup.enter="addTask" />
              <q-input v-model="newTask.dueAt" type="datetime-local" dense outlined style="width: 210px" aria-label="Prazo" />
              <q-btn flat round icon="add" color="primary" aria-label="Adicionar tarefa" :disable="!newTask.title" @click="addTask" />
            </div>
          </q-card-section>
        </template>

        <q-card-actions align="right">
          <q-btn flat label="Cancelar" v-close-popup />
          <q-btn color="primary" unelevated label="Salvar" :loading="saving" :disable="!form.title" @click="saveDeal" />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { getSocket } from '@/socket';
import ContactSelect from '@/components/ContactSelect.vue';
import { fmtDateTime, fromLocalInput, money } from '@/utils/dates';

const $q = useQuasar();
const pipelines = ref([]);
const pipelineId = ref(null);
const deals = ref([]);
const users = ref([]);
const ownerId = ref(null);
const search = ref('');
const dragId = ref(null);
const overStage = ref(null);
const dialog = ref(false);
const saving = ref(false);
const error = ref('');
const form = ref({});
const tasks = ref([]);
const newTask = ref({ title: '', dueAt: '' });

const pipeline = computed(() => pipelines.value.find((p) => p.id === pipelineId.value));
const stages = computed(() => pipeline.value?.stages ?? []);
const pipelineOptions = computed(() => pipelines.value.map((p) => ({ value: p.id, label: p.name })));
const stageOptions = computed(() => stages.value.map((s) => ({ value: s.id, label: s.name })));
const userOptions = computed(() => users.value.map((u) => ({ value: u.id, label: u.name })));
const ownerOptions = userOptions;
const byStage = (id) => deals.value.filter((d) => d.stageId === id).sort((a, b) => a.position - b.position || a.id - b.id);
const sum = (id) => byStage(id).reduce((s, d) => s + Number(d.value), 0);
const initials = (n) => n.split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });

async function loadPipelines() {
  pipelines.value = (await api.get('/pipelines')).data;
  if (!pipelines.value.some((p) => p.id === pipelineId.value)) pipelineId.value = pipelines.value[0]?.id ?? null;
}
async function loadDeals() {
  if (!pipelineId.value) return;
  try {
    deals.value = (await api.get(`/pipelines/${pipelineId.value}/deals`, { params: { ownerId: ownerId.value || undefined, search: search.value || undefined } })).data;
  } catch (e) {
    fail(e);
  }
}

/** Solta o cartão arrastado numa etapa (no fim, ou antes do cartão `before`). */
async function dropOn(stage, before) {
  const id = dragId.value;
  dragId.value = null;
  overStage.value = null;
  const deal = deals.value.find((d) => d.id === id);
  if (!deal || (before && before.id === id)) return;
  const list = byStage(stage.id).filter((d) => d.id !== id);
  let position;
  if (before) {
    const i = list.findIndex((d) => d.id === before.id);
    const prev = list[i - 1];
    position = prev ? (prev.position + before.position) / 2 : before.position - 1;
  } else {
    position = (list.at(-1)?.position ?? 0) + 1;
  }
  const old = { stageId: deal.stageId, position: deal.position };
  Object.assign(deal, { stageId: stage.id, position });
  try {
    Object.assign(deal, (await api.post(`/deals/${id}/move`, { stageId: stage.id, position })).data);
    if (stage.kind === 'WON') $q.notify({ type: 'positive', icon: 'emoji_events', message: `Negócio ganho: ${deal.title}` });
  } catch (e) {
    Object.assign(deal, old);
    fail(e);
  }
}

function openNew(stage) {
  error.value = '';
  tasks.value = [];
  form.value = { title: '', value: 0, stageId: stage?.id, contactId: null, contact: null, ownerId: null, notes: '' };
  dialog.value = true;
}
async function openDeal(d) {
  error.value = '';
  newTask.value = { title: '', dueAt: '' };
  form.value = { ...d, value: Number(d.value) };
  dialog.value = true;
  try {
    tasks.value = (await api.get(`/deals/${d.id}`)).data.tasks;
  } catch (e) {
    fail(e);
  }
}
async function saveDeal() {
  saving.value = true;
  error.value = '';
  const f = form.value;
  const body = { title: f.title, value: Number(f.value) || 0, contactId: f.contactId ?? null, ownerId: f.ownerId ?? null, notes: f.notes || null };
  try {
    if (f.id) {
      await api.put(`/deals/${f.id}`, body);
      const cur = deals.value.find((d) => d.id === f.id);
      if (cur && cur.stageId !== f.stageId) await api.post(`/deals/${f.id}/move`, { stageId: f.stageId });
    } else {
      await api.post('/deals', { ...body, pipelineId: pipelineId.value, stageId: f.stageId });
    }
    dialog.value = false;
    loadDeals();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
function removeDeal() {
  $q.dialog({ title: 'Excluir oportunidade', message: `Excluir "${form.value.title}"?`, cancel: true }).onOk(async () => {
    try {
      await api.delete(`/deals/${form.value.id}`);
      dialog.value = false;
      loadDeals();
    } catch (e) {
      fail(e);
    }
  });
}
async function addTask() {
  if (!newTask.value.title) return;
  try {
    const { data } = await api.post('/tasks', { title: newTask.value.title, dueAt: fromLocalInput(newTask.value.dueAt), dealId: form.value.id, contactId: form.value.contactId ?? null });
    tasks.value.push(data);
    newTask.value = { title: '', dueAt: '' };
    loadDeals();
  } catch (e) {
    fail(e);
  }
}
async function toggleTask(t) {
  try {
    Object.assign(t, (await api.post(`/tasks/${t.id}/toggle`)).data);
    loadDeals();
  } catch (e) {
    fail(e);
  }
}

// Outras pessoas mexendo no quadro
let timer = null;
const refresh = () => {
  clearTimeout(timer);
  timer = setTimeout(loadDeals, 600);
};
const onPipeline = async () => {
  await loadPipelines();
  loadDeals();
};
const socket = getSocket();
onMounted(async () => {
  try {
    const [, u] = await Promise.all([loadPipelines(), api.get('/users/directory')]);
    users.value = u.data;
    await loadDeals();
  } catch (e) {
    fail(e);
  }
  socket.on('deal:update', refresh);
  socket.on('deal:delete', refresh);
  socket.on('pipeline:update', onPipeline);
});
onBeforeUnmount(() => {
  socket.off('deal:update', refresh);
  socket.off('deal:delete', refresh);
  socket.off('pipeline:update', onPipeline);
  clearTimeout(timer);
});
</script>

<style scoped>
.kanban-page { height: calc(100vh - 50px); }
.board { flex: 1; overflow-x: auto; overflow-y: hidden; padding-bottom: 8px; margin-left: 0; }
.board > * { margin-left: 0; margin-right: 16px; }
.column-wrap { width: 280px; min-width: 280px; background: #f4f2fb; border-radius: 14px; max-height: 100%; transition: background 0.15s; }
.column-wrap.drop-target { background: #e9e3ff; }
.col-head { padding: 12px 10px 2px; }
.dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
.cards { min-height: 60px; }
.deal { border-radius: 10px; background: #fff; transition: box-shadow 0.15s, opacity 0.15s; }
.deal:hover, .deal:focus-visible { box-shadow: 0 2px 10px rgba(80, 60, 160, 0.14); outline: none; }
.deal.dragging { opacity: 0.45; }
</style>
