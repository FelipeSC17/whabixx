<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Motivos de encerramento</h2>
        <div class="wb-muted">Opções que o atendente escolhe ao encerrar uma conversa</div>
      </div>
      <q-btn color="primary" unelevated icon="add" label="Novo motivo" @click="add" />
    </div>

    <q-card class="wb-card q-mb-md">
      <q-card-section class="row items-center no-wrap">
        <div class="col">
          <div class="text-weight-bold">Exigir motivo ao encerrar</div>
          <div class="text-caption wb-muted">Quando ligado, só dá para encerrar escolhendo um motivo</div>
        </div>
        <q-toggle v-model="requireReason" color="primary" :disable="savingSetting" @update:model-value="saveSetting" />
      </q-card-section>
    </q-card>

    <q-card class="wb-card">
      <q-list separator>
        <q-item v-if="!loading && !rows.length"><q-item-section class="wb-muted">Nenhum motivo cadastrado.</q-item-section></q-item>
        <q-item v-for="r in rows" :key="r.id">
          <q-item-section>
            <q-item-label :class="{ 'text-grey-6': !r.isActive }">{{ r.name }}</q-item-label>
            <q-item-label v-if="!r.isActive" caption>Inativo (não aparece para o atendente)</q-item-label>
          </q-item-section>
          <q-item-section side class="row no-wrap items-center">
            <div class="row no-wrap items-center">
              <q-toggle :model-value="r.isActive" dense :aria-label="r.isActive ? 'Desativar' : 'Ativar'" @update:model-value="(v) => update(r, { isActive: v })" />
              <q-btn flat round dense icon="edit" aria-label="Renomear" @click="rename(r)" />
              <q-btn flat round dense icon="delete" color="negative" aria-label="Excluir" @click="remove(r)" />
            </div>
          </q-item-section>
        </q-item>
      </q-list>
    </q-card>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';

const $q = useQuasar();
const rows = ref([]);
const loading = ref(true);
const requireReason = ref(false);
const savingSetting = ref(false);
const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });

async function load() {
  try {
    const [r, s] = await Promise.all([api.get('/closing-reasons'), api.get('/tenant-settings')]);
    rows.value = r.data;
    requireReason.value = s.data.requireCloseReason;
  } catch (e) {
    fail(e);
  } finally {
    loading.value = false;
  }
}
async function saveSetting(v) {
  savingSetting.value = true;
  try {
    await api.put('/tenant-settings', { requireCloseReason: v });
  } catch (e) {
    requireReason.value = !v;
    fail(e);
  } finally {
    savingSetting.value = false;
  }
}
function add() {
  $q.dialog({ title: 'Novo motivo', prompt: { model: '', type: 'text', isValid: (v) => !!v.trim() }, cancel: true }).onOk(async (name) => {
    try {
      await api.post('/closing-reasons', { name });
      load();
    } catch (e) {
      fail(e);
    }
  });
}
function rename(r) {
  $q.dialog({ title: 'Renomear motivo', prompt: { model: r.name, type: 'text', isValid: (v) => !!v.trim() }, cancel: true }).onOk((name) => update(r, { name }));
}
async function update(r, data) {
  try {
    Object.assign(r, (await api.put(`/closing-reasons/${r.id}`, data)).data);
  } catch (e) {
    fail(e);
  }
}
function remove(r) {
  $q.dialog({ title: 'Excluir motivo', message: `Excluir "${r.name}"? Atendimentos já encerrados mantêm o texto.`, cancel: true }).onOk(async () => {
    try {
      await api.delete(`/closing-reasons/${r.id}`);
      load();
    } catch (e) {
      fail(e);
    }
  });
}
onMounted(load);
</script>
