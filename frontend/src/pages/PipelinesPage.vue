<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Funis de vendas</h2>
        <div class="wb-muted">Crie funis para cada processo (vendas, pós-venda, encomendas) e veja quanto está em jogo em cada etapa</div>
      </div>
      <q-btn color="primary" unelevated icon="add" label="Novo funil" @click="openForm(null)" />
    </div>

    <q-card v-for="p in pipelines" :key="p.id" class="wb-card q-mb-md">
      <q-card-section class="row items-center q-col-gutter-md">
        <div class="col-12 col-md">
          <div class="text-h6">{{ p.name }}</div>
          <div class="text-caption wb-muted">{{ p.stages.length }} etapas</div>
        </div>
        <div class="col-auto kpi"><div class="text-caption wb-muted">Em aberto</div><div class="text-subtitle1 text-weight-bold">{{ money(stats(p).open) }}</div></div>
        <div class="col-auto kpi"><div class="text-caption wb-muted">Ganho</div><div class="text-subtitle1 text-weight-bold text-positive">{{ money(stats(p).won) }}</div></div>
        <div class="col-auto kpi">
          <div class="text-caption wb-muted">Taxa de ganho</div>
          <div class="text-subtitle1 text-weight-bold">{{ stats(p).rate === null ? '—' : `${stats(p).rate}%` }}</div>
        </div>
        <div class="col-auto">
          <q-btn flat dense no-caps icon="view_kanban" label="Abrir quadro" color="primary" to="/kanban" />
          <q-btn flat round dense icon="edit" aria-label="Editar funil" @click="openForm(p)" />
          <q-btn v-if="auth.can('ADMIN') && pipelines.length > 1" flat round dense icon="delete" color="negative" aria-label="Excluir funil" @click="remove(p)" />
        </div>
      </q-card-section>
      <q-separator />
      <q-card-section class="row q-col-gutter-sm">
        <div v-for="s in p.stages" :key="s.id" class="col-6 col-sm-4 col-md-2">
          <div class="stage">
            <div class="text-caption ellipsis text-weight-medium row items-center no-wrap"><span class="dot q-mr-xs" :style="{ background: s.color }" aria-hidden="true" />{{ s.name }}</div>
            <div class="text-subtitle2">{{ s.dealCount }} <span class="text-caption wb-muted">{{ s.dealCount === 1 ? 'cartão' : 'cartões' }}</span></div>
            <div class="text-caption wb-muted">{{ money(s.dealValue) }}</div>
          </div>
        </div>
      </q-card-section>
    </q-card>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 620px; max-width: 95vw">
        <q-card-section class="text-h6">{{ form.id ? 'Editar funil' : 'Novo funil' }}</q-card-section>
        <q-card-section class="q-gutter-md">
          <q-input v-model="form.name" outlined label="Nome do funil" />
          <div class="text-subtitle2">Etapas (na ordem do quadro)</div>
          <div v-for="(s, i) in form.stages" :key="s.key" class="row items-center q-gutter-sm no-wrap">
            <input v-model="s.color" type="color" class="swatch" :aria-label="`Cor da etapa ${s.name}`" />
            <q-input v-model="s.name" dense outlined class="col" :aria-label="`Nome da etapa ${i + 1}`" />
            <q-select v-model="s.kind" :options="kinds" emit-value map-options dense outlined style="width: 150px" />
            <q-btn flat round dense icon="arrow_upward" :disable="i === 0" aria-label="Subir" @click="move(i, -1)" />
            <q-btn flat round dense icon="arrow_downward" :disable="i === form.stages.length - 1" aria-label="Descer" @click="move(i, 1)" />
            <q-btn flat round dense icon="close" :disable="form.stages.length === 1" aria-label="Remover etapa" @click="form.stages.splice(i, 1)" />
          </div>
          <q-btn flat dense no-caps icon="add" color="primary" label="Adicionar etapa" @click="addStage" />
          <div class="text-caption wb-muted">Etapas do tipo “Ganho” ou “Perdido” marcam a data de fechamento quando um cartão chega nelas.</div>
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
import { useAuth } from '@/stores/auth';
import { money } from '@/utils/dates';

const $q = useQuasar();
const auth = useAuth();
const pipelines = ref([]);
const dialog = ref(false);
const saving = ref(false);
const error = ref('');
const form = ref({ stages: [] });
const kinds = [
  { value: 'OPEN', label: 'Em andamento' },
  { value: 'WON', label: 'Ganho' },
  { value: 'LOST', label: 'Perdido' },
];
const palette = ['#7c5cff', '#3b82f6', '#f59e0b', '#ec4899', '#16a34a', '#6b7280', '#0ea5e9', '#ef4444'];
let seq = 0;

function stats(p) {
  const by = (k) => p.stages.filter((s) => s.kind === k);
  const won = by('WON').reduce((a, s) => a + s.dealValue, 0);
  const wonN = by('WON').reduce((a, s) => a + s.dealCount, 0);
  const lostN = by('LOST').reduce((a, s) => a + s.dealCount, 0);
  return { open: by('OPEN').reduce((a, s) => a + s.dealValue, 0), won, rate: wonN + lostN ? Math.round((wonN / (wonN + lostN)) * 100) : null };
}

async function load() {
  try {
    pipelines.value = (await api.get('/pipelines')).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  }
}
function openForm(p) {
  error.value = '';
  form.value = p
    ? { id: p.id, name: p.name, stages: p.stages.map((s) => ({ key: ++seq, id: s.id, name: s.name, color: s.color, kind: s.kind })) }
    : {
        name: '',
        stages: [
          { key: ++seq, name: 'Novo', color: palette[0], kind: 'OPEN' },
          { key: ++seq, name: 'Em andamento', color: palette[1], kind: 'OPEN' },
          { key: ++seq, name: 'Ganho', color: palette[4], kind: 'WON' },
          { key: ++seq, name: 'Perdido', color: palette[5], kind: 'LOST' },
        ],
      };
  dialog.value = true;
}
function addStage() {
  form.value.stages.push({ key: ++seq, name: 'Nova etapa', color: palette[form.value.stages.length % palette.length], kind: 'OPEN' });
}
function move(i, dir) {
  const st = form.value.stages;
  [st[i], st[i + dir]] = [st[i + dir], st[i]];
}
async function save() {
  saving.value = true;
  error.value = '';
  const body = { name: form.value.name, stages: form.value.stages.map(({ key: _k, ...s }) => s) };
  try {
    if (form.value.id) await api.put(`/pipelines/${form.value.id}`, body);
    else await api.post('/pipelines', body);
    dialog.value = false;
    load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
function remove(p) {
  $q.dialog({ title: 'Excluir funil', message: `Excluir "${p.name}" e todos os cartões dele? Não dá para desfazer.`, cancel: true }).onOk(async () => {
    try {
      await api.delete(`/pipelines/${p.id}`);
      load();
    } catch (e) {
      $q.notify({ type: 'negative', message: errorMessage(e) });
    }
  });
}
onMounted(load);
</script>

<style scoped>
.kpi { min-width: 120px; }
.stage { background: #f7f5fd; border-radius: 8px; padding: 6px 10px; }
.dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.swatch { width: 34px; height: 34px; border: none; background: none; padding: 0; cursor: pointer; }
</style>
