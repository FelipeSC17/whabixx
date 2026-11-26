<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Artigos de ajuda</h2>
        <div class="wb-muted">O conteúdo da Central de ajuda que todas as empresas veem</div>
      </div>
      <q-btn color="primary" unelevated icon="add" label="Novo artigo" @click="openForm(null)" />
    </div>

    <q-card class="wb-card">
      <q-table :rows="rows" :columns="columns" row-key="id" flat :loading="loading" no-data-label="Nenhum artigo ainda" :pagination="{ rowsPerPage: 25 }">
        <template #body-cell-published="p">
          <q-td :props="p"><q-badge :color="p.value ? 'positive' : 'grey-6'" :label="p.value ? 'Publicado' : 'Rascunho'" /></q-td>
        </template>
        <template #body-cell-actions="p">
          <q-td :props="p" class="text-right">
            <q-btn flat round dense icon="edit" aria-label="Editar" @click="openForm(p.row)" />
            <q-btn flat round dense icon="delete" color="negative" aria-label="Excluir" @click="remove(p.row)" />
          </q-td>
        </template>
      </q-table>
    </q-card>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 720px; max-width: 95vw">
        <q-card-section class="text-h6">{{ form.id ? 'Editar artigo' : 'Novo artigo' }}</q-card-section>
        <q-card-section class="q-gutter-md">
          <div class="row q-col-gutter-md">
            <q-select v-model="form.category" :options="categories" use-input new-value-mode="add-unique" hide-dropdown-icon fill-input hide-selected input-debounce="0" outlined label="Categoria" hint="Escolha ou digite uma nova" class="col-12 col-sm-6" @input-value="(v) => (form.category = v)" />
            <q-input v-model.number="form.position" type="number" min="0" outlined label="Ordem na categoria" class="col-12 col-sm-6" />
          </div>
          <q-input v-model="form.title" outlined label="Título" />
          <q-input v-model="form.body" type="textarea" outlined label="Conteúdo" :input-style="{ minHeight: '220px' }" />
          <q-input v-model="form.videoUrl" outlined label="Vídeo (opcional)" hint="Link do YouTube aparece dentro do artigo" />
          <q-toggle v-model="form.published" label="Publicado" />
          <q-banner v-if="error" dense class="bg-red-1 text-negative rounded-borders">{{ error }}</q-banner>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancelar" v-close-popup />
          <q-btn color="primary" unelevated label="Salvar" :loading="saving" :disable="!form.title || !form.body || !form.category" @click="save" />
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
const rows = ref([]);
const loading = ref(false);
const dialog = ref(false);
const saving = ref(false);
const error = ref('');
const form = ref({});
const columns = [
  { name: 'category', label: 'Categoria', field: 'category', align: 'left', sortable: true },
  { name: 'title', label: 'Título', field: 'title', align: 'left', sortable: true },
  { name: 'position', label: 'Ordem', field: 'position', align: 'right' },
  { name: 'published', label: 'Situação', field: 'published', align: 'left' },
  { name: 'actions', label: '', field: 'id', align: 'right' },
];
const categories = computed(() => [...new Set(['Primeiros passos', 'Atendimento', 'Conexões', 'Chatbots', 'Financeiro', ...rows.value.map((r) => r.category)])]);

async function load() {
  loading.value = true;
  try {
    rows.value = (await api.get('/saas/help')).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loading.value = false;
  }
}
function openForm(a) {
  error.value = '';
  form.value = a ? { ...a, videoUrl: a.videoUrl ?? '' } : { category: 'Primeiros passos', title: '', body: '', videoUrl: '', position: 0, published: true };
  dialog.value = true;
}
async function save() {
  saving.value = true;
  error.value = '';
  const f = form.value;
  const body = { category: f.category, title: f.title, body: f.body, videoUrl: f.videoUrl || null, position: Number(f.position) || 0, published: f.published };
  try {
    if (f.id) await api.put(`/saas/help/${f.id}`, body);
    else await api.post('/saas/help', body);
    dialog.value = false;
    load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
function remove(a) {
  $q.dialog({ title: 'Excluir artigo', message: `Excluir "${a.title}"?`, cancel: true }).onOk(async () => {
    await api.delete(`/saas/help/${a.id}`).catch((e) => $q.notify({ type: 'negative', message: errorMessage(e) }));
    load();
  });
}
onMounted(load);
</script>
