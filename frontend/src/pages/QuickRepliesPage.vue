<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Respostas rápidas</h2>
        <div class="wb-muted">No chat, digite <strong>/</strong> e o atalho para usar uma resposta</div>
      </div>
      <q-btn v-if="canEdit" color="primary" unelevated icon="add" label="Nova resposta" @click="openForm()" />
    </div>

    <q-card class="wb-card">
      <q-table :rows="rows" :columns="columns" row-key="id" flat :loading="loading" :filter="filter" no-data-label="Nenhuma resposta rápida">
        <template #top-right>
          <q-input v-model="filter" dense outlined placeholder="Buscar" clearable>
            <template #prepend><q-icon name="search" /></template>
          </q-input>
        </template>
        <template #body-cell-shortcut="p"><q-td :props="p"><q-badge color="indigo-1" text-color="primary" :label="`/${p.value}`" /></q-td></template>
        <template #body-cell-message="p"><q-td :props="p" class="msg-cell">{{ p.value }}</q-td></template>
        <template #body-cell-actions="p">
          <q-td :props="p" class="text-right no-wrap">
            <template v-if="canEdit">
              <q-btn flat round dense icon="edit" aria-label="Editar" @click="openForm(p.row)" />
              <q-btn flat round dense icon="delete" color="negative" aria-label="Excluir" @click="remove(p.row)" />
            </template>
          </q-td>
        </template>
      </q-table>
    </q-card>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 480px; max-width: 95vw">
        <q-card-section class="text-h6">{{ form.id ? 'Editar resposta' : 'Nova resposta' }}</q-card-section>
        <q-form @submit="save">
          <q-card-section class="q-gutter-md">
            <q-input v-model="form.shortcut" label="Atalho" prefix="/" outlined hint="Ex.: boasvindas"
              :rules="[(v) => !!v?.trim() || 'Informe o atalho']" />
            <q-input v-model="form.message" type="textarea" autogrow label="Mensagem" outlined :rules="[(v) => !!v?.trim() || 'Escreva a mensagem']" />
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
import { computed, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { useAuth } from '@/stores/auth';

const $q = useQuasar();
const auth = useAuth();
const canEdit = computed(() => auth.can('SUPERVISOR'));
const rows = ref([]);
const loading = ref(false);
const saving = ref(false);
const filter = ref('');
const dialog = ref(false);
const form = ref({});
const columns = [
  { name: 'shortcut', label: 'Atalho', field: 'shortcut', align: 'left', sortable: true },
  { name: 'message', label: 'Mensagem', field: 'message', align: 'left' },
  { name: 'actions', label: '', field: 'id', align: 'right' },
];
const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });

async function load() {
  loading.value = true;
  try {
    rows.value = (await api.get('/quick-replies')).data;
  } catch (e) {
    fail(e);
  } finally {
    loading.value = false;
  }
}

function openForm(r) {
  form.value = r ? { ...r } : { shortcut: '', message: '' };
  dialog.value = true;
}

async function save() {
  saving.value = true;
  try {
    const { id, shortcut, message } = form.value;
    if (id) await api.put(`/quick-replies/${id}`, { shortcut, message });
    else await api.post('/quick-replies', { shortcut, message });
    dialog.value = false;
    load();
  } catch (e) {
    fail(e);
  } finally {
    saving.value = false;
  }
}

function remove(r) {
  $q.dialog({ title: 'Excluir resposta', message: `Excluir /${r.shortcut}?`, cancel: true }).onOk(async () => {
    try {
      await api.delete(`/quick-replies/${r.id}`);
      load();
    } catch (e) {
      fail(e);
    }
  });
}

onMounted(load);
</script>

<style scoped>
.msg-cell { white-space: pre-wrap; max-width: 560px; }
</style>
