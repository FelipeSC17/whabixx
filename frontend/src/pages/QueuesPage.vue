<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Filas</h2>
        <div class="wb-muted">Setores que organizam os atendimentos (ex.: Vendas, Suporte)</div>
      </div>
      <q-btn color="primary" unelevated icon="add" label="Nova fila" @click="openForm()" />
    </div>

    <div v-if="!loading && !rows.length" class="text-center q-pa-xl wb-muted">Nenhuma fila. Sem filas, todos os atendentes veem todas as conversas aguardando.</div>
    <div class="row q-col-gutter-md">
      <div v-for="q in rows" :key="q.id" class="col-12 col-sm-6 col-lg-4">
        <q-card class="wb-card">
          <q-card-section class="row items-center no-wrap">
            <div class="queue-dot" :style="{ background: q.color }" />
            <div class="q-ml-sm col text-subtitle1 text-weight-bold ellipsis">{{ q.name }}</div>
            <q-btn flat round dense icon="edit" aria-label="Editar" @click="openForm(q)" />
            <q-btn flat round dense icon="delete" color="negative" aria-label="Excluir" @click="remove(q)" />
          </q-card-section>
          <q-card-section class="q-pt-none">
            <div class="text-caption wb-muted q-mb-xs">Atendentes nesta fila</div>
            <q-select :model-value="q.users.map((u) => u.id)" :options="userOptions" emit-value map-options multiple use-chips
              dense outlined placeholder="Escolha os atendentes" @update:model-value="(ids) => setUsers(q, ids)" />
          </q-card-section>
        </q-card>
      </div>
    </div>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 380px; max-width: 95vw">
        <q-card-section class="text-h6">{{ form.id ? 'Editar fila' : 'Nova fila' }}</q-card-section>
        <q-form @submit="save">
          <q-card-section class="q-gutter-md">
            <q-input v-model="form.name" label="Nome" outlined :rules="[(v) => !!v?.trim() || 'Informe o nome']" />
            <div>
              <div class="text-caption wb-muted q-mb-xs">Cor</div>
              <q-color v-model="form.color" format-model="hex" no-header no-footer default-view="palette" />
            </div>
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
const userOptions = ref([]);
const loading = ref(true);
const saving = ref(false);
const dialog = ref(false);
const form = ref({});
const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });

async function load() {
  try {
    const [q, u] = await Promise.all([api.get('/queues'), api.get('/users/directory')]);
    rows.value = q.data;
    userOptions.value = u.data.map((x) => ({ value: x.id, label: x.name }));
  } catch (e) {
    fail(e);
  } finally {
    loading.value = false;
  }
}

function openForm(q) {
  form.value = q ? { id: q.id, name: q.name, color: q.color } : { name: '', color: '#6d4df2' };
  dialog.value = true;
}

async function save() {
  saving.value = true;
  try {
    const { id, name, color } = form.value;
    const hex = (color || '#6d4df2').slice(0, 7);
    if (id) await api.put(`/queues/${id}`, { name, color: hex });
    else await api.post('/queues', { name, color: hex });
    dialog.value = false;
    load();
  } catch (e) {
    fail(e);
  } finally {
    saving.value = false;
  }
}

async function setUsers(q, ids) {
  try {
    const { data } = await api.put(`/queues/${q.id}/users`, { userIds: ids });
    q.users = data.users;
  } catch (e) {
    fail(e);
  }
}

function remove(q) {
  $q.dialog({ title: 'Excluir fila', message: `Excluir a fila "${q.name}"? Os atendimentos dela ficam sem fila.`, cancel: true, persistent: true })
    .onOk(async () => {
      try {
        await api.delete(`/queues/${q.id}`);
        load();
      } catch (e) {
        fail(e);
      }
    });
}

onMounted(load);
</script>

<style scoped>
.queue-dot { width: 14px; height: 14px; border-radius: 50%; flex: none; }
</style>
