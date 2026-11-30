<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Formulários</h2>
        <div class="wb-muted">Página de cadastro para anúncios, bio e site. Quem preenche vira lead, contato com etiqueta e (se quiser) cartão no Kanban.</div>
      </div>
      <q-btn flat no-caps color="primary" icon="list_alt" label="Ver leads" to="/leads" class="q-mr-sm" />
      <q-btn color="primary" unelevated icon="add" label="Novo formulário" @click="openForm(null)" />
    </div>

    <div v-if="loaded && !rows.length" class="text-center q-pa-xl wb-muted">Nenhum formulário criado.</div>
    <div class="row q-col-gutter-md">
      <div v-for="f in rows" :key="f.id" class="col-12 col-md-6">
        <q-card class="wb-card full-height">
          <q-card-section>
            <div class="row items-center no-wrap">
              <div class="col text-subtitle1 text-weight-bold ellipsis">{{ f.title }}</div>
              <q-badge :color="f.active ? 'positive' : 'grey-6'" :label="f.active ? 'Publicado' : 'Pausado'" />
            </div>
            <div class="text-caption wb-muted">{{ f.fields.length }} campos · {{ f.leads }} {{ f.leads === 1 ? 'lead' : 'leads' }}{{ f.createDeal ? ' · cria cartão no Kanban' : '' }}</div>
            <div class="link-box row items-center no-wrap q-mt-sm">
              <div class="col ellipsis text-caption">{{ urlFor(f) }}</div>
              <q-btn flat dense round size="sm" icon="content_copy" aria-label="Copiar link" @click="copy(urlFor(f))" />
              <q-btn flat dense round size="sm" icon="open_in_new" aria-label="Abrir formulário" :href="urlFor(f)" target="_blank" />
            </div>
          </q-card-section>
          <q-card-actions align="right">
            <q-btn flat dense no-caps icon="list_alt" label="Leads" :to="{ path: '/leads', query: { formId: f.id } }" />
            <q-btn flat dense no-caps icon="edit" label="Editar" @click="openForm(f)" />
            <q-btn flat dense no-caps icon="delete" color="negative" label="Excluir" @click="remove(f)" />
          </q-card-actions>
        </q-card>
      </div>
    </div>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 760px; max-width: 95vw">
        <q-card-section class="text-h6">{{ form.id ? 'Editar formulário' : 'Novo formulário' }}</q-card-section>
        <q-card-section class="q-gutter-md">
          <div class="row q-col-gutter-sm">
            <q-input v-model="form.title" outlined label="Título" class="col-12 col-sm-7" @update:model-value="suggest" />
            <q-input v-model="form.slug" outlined label="Endereço" :prefix="'/f/'" class="col-12 col-sm-5" />
          </div>
          <q-input v-model="form.description" outlined type="textarea" autogrow label="Texto de apresentação (opcional)" />

          <div class="text-subtitle2">Campos</div>
          <div v-for="(fd, i) in form.fields" :key="fd.uid" class="field-row row q-col-gutter-sm items-center">
            <q-input v-model="fd.label" outlined dense label="Pergunta" class="col-12 col-sm-4" @update:model-value="(v) => autoKey(fd, v)" />
            <q-select v-model="fd.type" :options="types" emit-value map-options outlined dense label="Tipo" class="col-6 col-sm-3" />
            <div class="col-6 col-sm-2"><q-checkbox v-model="fd.required" label="Obrigatório" dense /></div>
            <div class="col-12 col-sm-3 row justify-end no-wrap">
              <q-btn flat round dense icon="arrow_upward" :disable="i === 0" aria-label="Subir" @click="move(i, -1)" />
              <q-btn flat round dense icon="arrow_downward" :disable="i === form.fields.length - 1" aria-label="Descer" @click="move(i, 1)" />
              <q-btn flat round dense icon="close" :disable="form.fields.length === 1" aria-label="Remover campo" @click="form.fields.splice(i, 1)" />
            </div>
            <q-select v-if="fd.type === 'select'" v-model="fd.options" outlined dense multiple use-chips use-input new-value-mode="add-unique" hide-dropdown-icon label="Opções (digite e tecle Enter)" class="col-12" />
          </div>
          <q-btn flat dense no-caps color="primary" icon="add" label="Adicionar campo" @click="addField" />
          <div class="text-caption wb-muted">Tenha um campo do tipo <b>WhatsApp</b> para o lead virar contato e você poder conversar com ele.</div>

          <q-select v-model="form.tagIds" :options="tagOptions" emit-value map-options multiple use-chips outlined label="Etiquetas para quem preencher" />
          <q-input v-model="form.successMessage" outlined label="Mensagem depois de enviar" />
          <div class="row q-gutter-md">
            <q-toggle v-model="form.createDeal" label="Criar cartão no Kanban" />
            <q-toggle v-model="form.active" label="Publicado" />
          </div>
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
import { copyToClipboard, useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';

const $q = useQuasar();
const rows = ref([]);
const loaded = ref(false);
const dialog = ref(false);
const saving = ref(false);
const error = ref('');
const form = ref({ fields: [] });
const tagOptions = ref([]);
const types = [
  { value: 'text', label: 'Texto curto' },
  { value: 'phone', label: 'WhatsApp' },
  { value: 'email', label: 'E-mail' },
  { value: 'textarea', label: 'Texto longo' },
  { value: 'select', label: 'Escolha' },
];
let uid = 0;
let touched = false;
const slugify = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const keyify = (s) => slugify(s).replace(/-/g, '_').replace(/^[^a-z]+/, '').slice(0, 30) || 'campo';
const urlFor = (f) => `${window.location.origin}/#/f/${f.slug}`;

async function load() {
  try {
    rows.value = (await api.get('/lead-forms')).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loaded.value = true;
  }
}
function suggest(t) {
  if (!form.value.id && !touched) form.value.slug = slugify(t || '');
}
function autoKey(fd, label) {
  if (!fd.keyLocked) fd.key = keyify(label || '');
}
function addField() {
  form.value.fields.push({ uid: ++uid, key: '', label: '', type: 'text', required: false, options: [] });
}
function move(i, d) {
  const f = form.value.fields;
  [f[i], f[i + d]] = [f[i + d], f[i]];
}
async function openForm(f) {
  error.value = '';
  touched = !!f;
  form.value = f
    ? { ...f, fields: f.fields.map((x) => ({ ...x, uid: ++uid, keyLocked: true, options: x.options ?? [] })), tagIds: [...(f.tagIds ?? [])] }
    : {
        title: '', slug: '', description: '', successMessage: 'Recebemos seus dados! Em breve entraremos em contato.', tagIds: [], createDeal: false, active: true,
        fields: [
          { uid: ++uid, key: 'nome', label: 'Seu nome', type: 'text', required: true, options: [] },
          { uid: ++uid, key: 'whatsapp', label: 'Seu WhatsApp', type: 'phone', required: true, options: [] },
        ],
      };
  dialog.value = true;
  try {
    tagOptions.value = (await api.get('/tags')).data.map((t) => ({ value: t.id, label: t.name }));
  } catch {
    /* etiquetas opcionais */
  }
}
async function save() {
  saving.value = true;
  error.value = '';
  const f = form.value;
  // Códigos dos campos únicos (ex.: dois "telefone" viram telefone e telefone_2).
  const seen = new Map();
  const fields = f.fields.map((x) => {
    let key = x.key || keyify(x.label);
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n > 1) key = `${key}_${n}`;
    return { key, label: x.label, type: x.type, required: x.required, ...(x.type === 'select' ? { options: x.options } : {}) };
  });
  const body = { slug: f.slug, title: f.title, description: f.description || null, fields, successMessage: f.successMessage, tagIds: f.tagIds, createDeal: f.createDeal, active: f.active };
  try {
    if (f.id) await api.put(`/lead-forms/${f.id}`, body);
    else await api.post('/lead-forms', body);
    dialog.value = false;
    load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
async function copy(v) {
  await copyToClipboard(v);
  $q.notify({ type: 'positive', message: 'Link copiado' });
}
function remove(f) {
  $q.dialog({ title: 'Excluir formulário', message: `Excluir "${f.title}" e os ${f.leads} leads recebidos? Os contatos criados continuam.`, cancel: true }).onOk(async () => {
    await api.delete(`/lead-forms/${f.id}`).catch((e) => $q.notify({ type: 'negative', message: errorMessage(e) }));
    load();
  });
}
onMounted(load);
</script>

<style scoped>
.link-box { background: #f4f1ff; border-radius: 8px; padding: 2px 4px 2px 10px; }
.field-row { border: 1px dashed rgba(120, 110, 160, 0.3); border-radius: 10px; padding: 4px 8px 8px; margin-left: 0; }
</style>
