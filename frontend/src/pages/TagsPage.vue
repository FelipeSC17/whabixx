<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Etiquetas</h2>
        <div class="wb-muted">Marque contatos (ex.: VIP, Lead quente) para encontrar e filtrar rápido</div>
      </div>
      <q-btn color="primary" unelevated icon="add" label="Nova etiqueta" @click="openForm()" />
    </div>

    <div v-if="!loading && !rows.length" class="text-center q-pa-xl wb-muted">Nenhuma etiqueta ainda.</div>
    <div class="row q-col-gutter-md">
      <div v-for="t in rows" :key="t.id" class="col-12 col-sm-6 col-md-4 col-lg-3">
        <q-card class="wb-card">
          <q-card-section class="row items-center no-wrap">
            <q-chip :style="{ background: t.color }" text-color="white" class="q-ma-none text-weight-bold">{{ t.name }}</q-chip>
            <q-space />
            <q-btn flat round dense icon="edit" aria-label="Editar" @click="openForm(t)" />
            <q-btn flat round dense icon="delete" color="negative" aria-label="Excluir" @click="remove(t)" />
          </q-card-section>
          <q-card-section class="q-pt-none text-caption wb-muted">
            {{ t._count?.contacts || 0 }} contato(s)
          </q-card-section>
        </q-card>
      </div>
    </div>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 360px; max-width: 95vw">
        <q-card-section class="text-h6">{{ form.id ? 'Editar etiqueta' : 'Nova etiqueta' }}</q-card-section>
        <q-form @submit="save">
          <q-card-section class="q-gutter-md">
            <q-input v-model="form.name" label="Nome" outlined maxlength="40" :rules="[(v) => !!v?.trim() || 'Informe o nome']" />
            <q-color v-model="form.color" format-model="hex" no-header no-footer default-view="palette" />
          </q-card-section>
          <q-card-actions align="right">
            <q-btn flat label="Cancelar" v-close-popup />
            <q-btn type="submit" color="primary" unelevated label="Salvar" :loading="saving" />
          </q-card-actions>
        </q-form>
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
const form = ref({});
const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });

async function load() {
  try {
    rows.value = (await api.get('/tags')).data;
  } catch (e) {
    fail(e);
  } finally {
    loading.value = false;
  }
}
function openForm(t) {
  form.value = t ? { id: t.id, name: t.name, color: t.color } : { name: '', color: '#3fb6d0' };
  dialog.value = true;
}
async function save() {
  saving.value = true;
  try {
    const { id, name, color } = form.value;
    const payload = { name, color: (color || '#3fb6d0').slice(0, 7) };
    if (id) await api.put(`/tags/${id}`, payload);
    else await api.post('/tags', payload);
    dialog.value = false;
    load();
  } catch (e) {
    fail(e);
  } finally {
    saving.value = false;
  }
}
function remove(t) {
  $q.dialog({ title: 'Excluir etiqueta', message: `Excluir "${t.name}"? Ela sai de todos os contatos.`, cancel: true }).onOk(async () => {
    try {
      await api.delete(`/tags/${t.id}`);
      load();
    } catch (e) {
      fail(e);
    }
  });
}
onMounted(load);
</script>
