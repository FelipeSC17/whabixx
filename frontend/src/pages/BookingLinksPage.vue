<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Links de agendamento</h2>
        <div class="wb-muted">Mande o link para o cliente escolher um horário livre sozinho; ele cai direto na agenda</div>
      </div>
      <q-btn v-if="auth.can('ADMIN')" color="primary" unelevated icon="add_link" label="Novo link" @click="openForm(null)" />
    </div>

    <div v-if="loaded && !pages.length" class="text-center q-pa-xl wb-muted">Nenhum link criado ainda.</div>
    <div class="row q-col-gutter-md">
      <div v-for="p in pages" :key="p.id" class="col-12 col-md-6">
        <q-card class="wb-card full-height">
          <q-card-section>
            <div class="row items-center no-wrap">
              <div class="col text-h6 ellipsis">{{ p.title }}</div>
              <q-badge :color="p.active ? 'positive' : 'grey-6'" :label="p.active ? 'Ativo' : 'Pausado'" />
            </div>
            <div class="text-caption wb-muted">
              {{ p.durationMin }} min<span v-if="p.user"> · {{ p.user.name }}</span> · {{ p._count.appointments }} agendamentos
            </div>
            <div class="link-box row items-center no-wrap q-mt-sm">
              <div class="col ellipsis text-caption">{{ urlFor(p) }}</div>
              <q-btn flat dense round size="sm" icon="content_copy" aria-label="Copiar link" @click="copy(p)" />
              <q-btn flat dense round size="sm" icon="open_in_new" aria-label="Abrir link" :href="urlFor(p)" target="_blank" />
            </div>
          </q-card-section>
          <q-card-actions v-if="auth.can('ADMIN')" align="right">
            <q-btn flat dense no-caps icon="edit" label="Editar" @click="openForm(p)" />
            <q-btn flat dense no-caps icon="delete" color="negative" label="Excluir" @click="remove(p)" />
          </q-card-actions>
        </q-card>
      </div>
    </div>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 700px; max-width: 95vw">
        <q-card-section class="text-h6">{{ form.id ? 'Editar link' : 'Novo link de agendamento' }}</q-card-section>
        <q-card-section class="q-gutter-md">
          <q-input v-model="form.title" outlined label="Nome do serviço (aparece para o cliente)" @update:model-value="suggestSlug" />
          <q-input v-model="form.slug" outlined label="Endereço do link" :prefix="`${base}/#/agendar/`" hint="Só letras minúsculas, números e hífen" />
          <q-input v-model="form.description" type="textarea" autogrow outlined label="Descrição (opcional)" />
          <div class="row q-col-gutter-md">
            <q-select v-model="form.durationMin" :options="[15, 20, 30, 45, 60, 90, 120]" outlined label="Duração (min)" class="col-6 col-sm-3" />
            <q-input v-model.number="form.minNoticeHours" type="number" min="0" outlined label="Antecedência (h)" class="col-6 col-sm-3" />
            <q-input v-model.number="form.maxDaysAhead" type="number" min="1" max="180" outlined label="Até quantos dias" class="col-6 col-sm-3" />
            <q-select v-model="form.reminderHours" :options="reminders" emit-value map-options outlined label="Lembrete" class="col-6 col-sm-3" />
          </div>
          <q-select v-model="form.userId" :options="userOptions" emit-value map-options clearable outlined label="Profissional (opcional)" hint="Com profissional, os horários dele já ocupados na agenda ficam indisponíveis" />

          <div class="text-subtitle2">Horários disponíveis</div>
          <div v-for="d in days" :key="d.key" class="row items-start q-gutter-sm">
            <q-toggle :model-value="form.availability[d.key].length > 0" :label="d.label" style="width: 120px" @update:model-value="(on) => (form.availability[d.key] = on ? [['09:00', '18:00']] : [])" />
            <div class="col">
              <div v-for="(r, i) in form.availability[d.key]" :key="i" class="row items-center q-gutter-sm q-mb-xs">
                <q-input v-model="r[0]" type="time" dense outlined style="width: 120px" :aria-label="`${d.label} início`" />
                <span>às</span>
                <q-input v-model="r[1]" type="time" dense outlined style="width: 120px" :aria-label="`${d.label} fim`" />
                <q-btn flat round dense icon="remove_circle_outline" aria-label="Remover faixa" @click="form.availability[d.key].splice(i, 1)" />
                <q-btn v-if="i === form.availability[d.key].length - 1" flat round dense icon="add_circle_outline" aria-label="Outra faixa" @click="form.availability[d.key].push(['13:00', '18:00'])" />
              </div>
              <div v-if="!form.availability[d.key].length" class="wb-muted q-pt-sm">Sem atendimento</div>
            </div>
          </div>
          <q-toggle v-model="form.active" label="Link ativo (aceitando agendamentos)" />
          <q-banner v-if="error" dense class="bg-red-1 text-negative rounded-borders">{{ error }}</q-banner>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancelar" v-close-popup />
          <q-btn color="primary" unelevated label="Salvar" :loading="saving" :disable="!form.title || !form.slug" @click="save" />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { copyToClipboard, useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { useAuth } from '@/stores/auth';

const $q = useQuasar();
const auth = useAuth();
const pages = ref([]);
const users = ref([]);
const loaded = ref(false);
const dialog = ref(false);
const saving = ref(false);
const error = ref('');
const form = ref({ availability: {} });
const base = window.location.origin;
const days = [
  { key: 'mon', label: 'Segunda' },
  { key: 'tue', label: 'Terça' },
  { key: 'wed', label: 'Quarta' },
  { key: 'thu', label: 'Quinta' },
  { key: 'fri', label: 'Sexta' },
  { key: 'sat', label: 'Sábado' },
  { key: 'sun', label: 'Domingo' },
];
const reminders = [
  { value: 0, label: 'Sem lembrete' },
  { value: 2, label: '2 h antes' },
  { value: 24, label: '1 dia antes' },
  { value: 48, label: '2 dias antes' },
];
const userOptions = computed(() => users.value.map((u) => ({ value: u.id, label: u.name })));
const urlFor = (p) => `${base}/#/agendar/${p.slug}`;
const slugify = (s) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });

async function load() {
  try {
    pages.value = (await api.get('/booking-pages')).data;
  } catch (e) {
    fail(e);
  } finally {
    loaded.value = true;
  }
}
let slugTouched = false;
function suggestSlug(title) {
  if (!form.value.id && !slugTouched) form.value.slug = slugify(title || '');
}
function openForm(p) {
  error.value = '';
  slugTouched = !!p;
  const week = (from) => Object.fromEntries(days.map((d) => [d.key, (from?.[d.key] ?? []).map((r) => [...r])]));
  form.value = p
    ? { ...p, availability: week(p.availability) }
    : {
        title: '', slug: '', description: '', durationMin: 30, minNoticeHours: 2, maxDaysAhead: 30, reminderHours: 24, userId: null, active: true,
        availability: week({ mon: [['09:00', '12:00'], ['13:00', '18:00']], tue: [['09:00', '12:00'], ['13:00', '18:00']], wed: [['09:00', '12:00'], ['13:00', '18:00']], thu: [['09:00', '12:00'], ['13:00', '18:00']], fri: [['09:00', '12:00'], ['13:00', '18:00']] }),
      };
  dialog.value = true;
}
async function save() {
  saving.value = true;
  error.value = '';
  const f = form.value;
  const body = {
    slug: f.slug, title: f.title, description: f.description || null, durationMin: Number(f.durationMin), availability: f.availability,
    minNoticeHours: Number(f.minNoticeHours), maxDaysAhead: Number(f.maxDaysAhead), userId: f.userId ?? null, reminderHours: f.reminderHours, active: f.active,
  };
  try {
    if (f.id) await api.put(`/booking-pages/${f.id}`, body);
    else await api.post('/booking-pages', body);
    dialog.value = false;
    load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
async function copy(p) {
  await copyToClipboard(urlFor(p));
  $q.notify({ type: 'positive', message: 'Link copiado' });
}
function remove(p) {
  $q.dialog({ title: 'Excluir link', message: `Excluir "${p.title}"? Os agendamentos já feitos continuam na agenda.`, cancel: true }).onOk(async () => {
    try {
      await api.delete(`/booking-pages/${p.id}`);
      load();
    } catch (e) {
      fail(e);
    }
  });
}
onMounted(async () => {
  try {
    users.value = (await api.get('/users/directory')).data;
  } catch (e) {
    fail(e);
  }
  load();
});
</script>

<style scoped>
.link-box { background: #f4f1ff; border-radius: 8px; padding: 2px 4px 2px 10px; }
</style>
