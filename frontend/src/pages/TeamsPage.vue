<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Equipes</h2>
        <div class="wb-muted">Grupos de atendentes (ex.: turno da manhã, time de vendas)</div>
      </div>
      <q-btn color="primary" unelevated icon="group_add" label="Nova equipe" @click="add" />
    </div>

    <div v-if="!loading && !rows.length" class="text-center q-pa-xl wb-muted">Nenhuma equipe ainda.</div>
    <div class="row q-col-gutter-md">
      <div v-for="t in rows" :key="t.id" class="col-12 col-md-6">
        <q-card class="wb-card">
          <q-card-section class="row items-center no-wrap">
            <q-icon name="groups" size="22px" color="primary" />
            <div class="q-ml-sm col text-subtitle1 text-weight-bold ellipsis">{{ t.name }}</div>
            <q-btn flat round dense icon="edit" aria-label="Renomear" @click="rename(t)" />
            <q-btn flat round dense icon="delete" color="negative" aria-label="Excluir" @click="remove(t)" />
          </q-card-section>
          <q-card-section class="q-pt-none">
            <q-select :model-value="t.users.map((u) => u.id)" :options="userOptions" emit-value map-options multiple use-chips
              dense outlined label="Membros" @update:model-value="(ids) => setUsers(t, ids)" />
          </q-card-section>
        </q-card>
      </div>
    </div>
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
const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });

async function load() {
  try {
    const [t, u] = await Promise.all([api.get('/teams'), api.get('/users/directory')]);
    rows.value = t.data;
    userOptions.value = u.data.map((x) => ({ value: x.id, label: x.name }));
  } catch (e) {
    fail(e);
  } finally {
    loading.value = false;
  }
}
function add() {
  $q.dialog({ title: 'Nova equipe', prompt: { model: '', type: 'text', isValid: (v) => !!v.trim() }, cancel: true }).onOk(async (name) => {
    try {
      await api.post('/teams', { name });
      load();
    } catch (e) {
      fail(e);
    }
  });
}
function rename(t) {
  $q.dialog({ title: 'Renomear equipe', prompt: { model: t.name, type: 'text', isValid: (v) => !!v.trim() }, cancel: true }).onOk(async (name) => {
    try {
      Object.assign(t, (await api.put(`/teams/${t.id}`, { name })).data);
    } catch (e) {
      fail(e);
    }
  });
}
async function setUsers(t, ids) {
  try {
    t.users = (await api.put(`/teams/${t.id}/users`, { userIds: ids })).data.users;
  } catch (e) {
    fail(e);
  }
}
function remove(t) {
  $q.dialog({ title: 'Excluir equipe', message: `Excluir a equipe "${t.name}"? Os usuários continuam no sistema.`, cancel: true }).onOk(async () => {
    try {
      await api.delete(`/teams/${t.id}`);
      load();
    } catch (e) {
      fail(e);
    }
  });
}
onMounted(load);
</script>
