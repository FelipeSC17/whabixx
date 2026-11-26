<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Comunicados</h2>
        <div class="wb-muted">Avisos que aparecem no topo do sistema para as empresas (manutenção, novidades, cobranças)</div>
      </div>
      <q-btn color="primary" unelevated icon="campaign" label="Novo comunicado" @click="openForm(null)" />
    </div>

    <div v-if="loaded && !rows.length" class="text-center q-pa-xl wb-muted">Nenhum comunicado.</div>
    <q-card v-for="a in rows" :key="a.id" class="wb-card q-mb-sm">
      <q-card-section class="row no-wrap items-start q-col-gutter-md">
        <div class="col">
          <div class="row items-center q-gutter-sm">
            <div class="text-subtitle1 text-weight-bold">{{ a.title }}</div>
            <q-badge :color="levels[a.level].color" :label="levels[a.level].label" />
            <q-badge outline color="grey-7" :label="a.audience === 'admins' ? 'Só administradores' : 'Todos'" />
            <q-badge v-if="!isLive(a)" outline color="grey-6" :label="a.active ? 'Fora do período' : 'Desativado'" />
          </div>
          <div class="text-body2 q-mt-xs body">{{ a.body }}</div>
          <div class="text-caption wb-muted q-mt-xs">
            De {{ fmt(a.startsAt) }}{{ a.endsAt ? ` até ${fmt(a.endsAt)}` : ' em diante' }} · {{ a._count.reads }} {{ a._count.reads === 1 ? 'pessoa leu' : 'pessoas leram' }}
          </div>
        </div>
        <div class="col-auto">
          <q-btn flat round dense icon="edit" aria-label="Editar" @click="openForm(a)" />
          <q-btn flat round dense icon="delete" color="negative" aria-label="Excluir" @click="remove(a)" />
        </div>
      </q-card-section>
    </q-card>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 560px; max-width: 95vw">
        <q-card-section class="text-h6">{{ form.id ? 'Editar comunicado' : 'Novo comunicado' }}</q-card-section>
        <q-card-section class="q-gutter-md">
          <q-input v-model="form.title" outlined label="Título" />
          <q-input v-model="form.body" type="textarea" autogrow outlined label="Mensagem" />
          <div class="row q-col-gutter-md">
            <q-select v-model="form.level" :options="levelOptions" emit-value map-options outlined dense label="Tipo" class="col-6" />
            <q-select v-model="form.audience" :options="audiences" emit-value map-options outlined dense label="Quem vê" class="col-6" />
            <q-input v-model="form.startsAt" type="datetime-local" outlined dense stack-label label="Mostrar a partir de" class="col-6" />
            <q-input v-model="form.endsAt" type="datetime-local" outlined dense stack-label label="Até (opcional)" class="col-6" />
          </div>
          <q-toggle v-model="form.active" label="Ativo" />
          <q-banner v-if="error" dense class="bg-red-1 text-negative rounded-borders">{{ error }}</q-banner>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancelar" v-close-popup />
          <q-btn color="primary" unelevated label="Publicar" :loading="saving" :disable="!form.title || !form.body" @click="save" />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { fmtDateTime as fmt, fromLocalInput, toLocalInput } from '@/utils/dates';

const $q = useQuasar();
const rows = ref([]);
const loaded = ref(false);
const dialog = ref(false);
const saving = ref(false);
const error = ref('');
const form = ref({});
const levels = { info: { label: 'Informativo', color: 'primary' }, warning: { label: 'Atenção', color: 'orange-8' }, success: { label: 'Novidade', color: 'positive' } };
const levelOptions = Object.entries(levels).map(([value, l]) => ({ value, label: l.label }));
const audiences = [{ value: 'all', label: 'Todos os usuários' }, { value: 'admins', label: 'Só administradores' }];
const isLive = (a) => a.active && new Date(a.startsAt) <= new Date() && (!a.endsAt || new Date(a.endsAt) > new Date());

async function load() {
  try {
    rows.value = (await api.get('/saas/announcements')).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loaded.value = true;
  }
}
function openForm(a) {
  error.value = '';
  form.value = a
    ? { ...a, startsAt: toLocalInput(a.startsAt), endsAt: toLocalInput(a.endsAt) }
    : { title: '', body: '', level: 'info', audience: 'all', startsAt: toLocalInput(new Date()), endsAt: '', active: true };
  dialog.value = true;
}
async function save() {
  saving.value = true;
  error.value = '';
  const f = form.value;
  const body = { title: f.title, body: f.body, level: f.level, audience: f.audience, startsAt: fromLocalInput(f.startsAt) ?? undefined, endsAt: fromLocalInput(f.endsAt), active: f.active };
  try {
    if (f.id) await api.put(`/saas/announcements/${f.id}`, body);
    else await api.post('/saas/announcements', body);
    dialog.value = false;
    load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
function remove(a) {
  $q.dialog({ title: 'Excluir comunicado', message: `Excluir "${a.title}"?`, cancel: true }).onOk(async () => {
    await api.delete(`/saas/announcements/${a.id}`).catch((e) => $q.notify({ type: 'negative', message: errorMessage(e) }));
    load();
  });
}
onMounted(load);
</script>

<style scoped>
.body { white-space: pre-wrap; }
</style>
