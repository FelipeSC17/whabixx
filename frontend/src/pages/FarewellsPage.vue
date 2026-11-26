<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Mensagem de Despedida</h2>
        <div class="wb-muted">Ao encerrar um atendimento, o atendente escolhe uma destas mensagens para enviar ao cliente. A marcada como padrão já vem selecionada.</div>
      </div>
      <q-btn color="primary" unelevated icon="add" label="Nova mensagem" @click="openForm(null)" />
    </div>

    <div v-if="loaded && !rows.length" class="text-center q-pa-xl wb-muted">Nenhuma mensagem de despedida ainda.</div>
    <div class="row q-col-gutter-md">
      <div v-for="f in rows" :key="f.id" class="col-12 col-md-6">
        <q-card class="wb-card full-height">
          <q-card-section>
            <div class="row items-center q-gutter-sm">
              <div class="text-subtitle1 text-weight-bold">{{ f.title }}</div>
              <q-badge v-if="f.isDefault" color="primary" label="Padrão" />
            </div>
            <div class="bubble q-mt-sm">{{ f.body }}</div>
          </q-card-section>
          <q-card-actions align="right">
            <q-btn flat dense no-caps icon="edit" label="Editar" @click="openForm(f)" />
            <q-btn flat dense no-caps icon="delete" color="negative" label="Excluir" @click="remove(f)" />
          </q-card-actions>
        </q-card>
      </div>
    </div>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 520px; max-width: 95vw">
        <q-card-section class="text-h6">{{ form.id ? 'Editar mensagem' : 'Nova mensagem de despedida' }}</q-card-section>
        <q-card-section class="q-gutter-md">
          <q-input v-model="form.title" outlined label="Nome (só para a equipe)" />
          <q-input v-model="form.body" type="textarea" autogrow outlined label="Mensagem" hint="Use {{primeiro_nome}} ou {{nome}} para chamar o cliente pelo nome" />
          <q-toggle v-model="form.isDefault" label="Usar como padrão" />
          <q-banner v-if="error" dense class="bg-red-1 text-negative rounded-borders">{{ error }}</q-banner>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancelar" v-close-popup />
          <q-btn color="primary" unelevated label="Salvar" :loading="saving" :disable="!form.title || !form.body" @click="save" />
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
const loaded = ref(false);
const dialog = ref(false);
const saving = ref(false);
const error = ref('');
const form = ref({});
async function load() {
  try {
    rows.value = (await api.get('/farewells')).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loaded.value = true;
  }
}
function openForm(f) {
  error.value = '';
  form.value = f ? { ...f } : { title: '', body: 'Obrigado pelo contato, {{primeiro_nome}}! Qualquer coisa, é só chamar. 😊', isDefault: !rows.value.length };
  dialog.value = true;
}
async function save() {
  saving.value = true;
  error.value = '';
  const { id, title, body, isDefault } = form.value;
  try {
    if (id) await api.put(`/farewells/${id}`, { title, body, isDefault });
    else await api.post('/farewells', { title, body, isDefault });
    dialog.value = false;
    load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
function remove(f) {
  $q.dialog({ title: 'Excluir mensagem', message: `Excluir "${f.title}"?`, cancel: true }).onOk(async () => {
    await api.delete(`/farewells/${f.id}`).catch((e) => $q.notify({ type: 'negative', message: errorMessage(e) }));
    load();
  });
}
onMounted(load);
</script>

<style scoped>
.bubble { background: #e8f7ee; border-radius: 4px 14px 14px 14px; padding: 10px 12px; white-space: pre-wrap; display: inline-block; max-width: 100%; }
</style>
