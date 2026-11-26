<template>
  <q-page padding>
    <div class="q-mb-md">
      <h2 class="wb-page-title">{{ isDelete ? 'Registro de exclusões' : 'Registro de alterações' }}</h2>
      <div class="wb-muted">
        {{ isDelete ? 'Tudo que foi apagado no sistema: o quê, por quem e quando.' : 'Edições de cadastros e configurações: o que mudou, por quem e quando.' }}
      </div>
    </div>

    <q-card class="wb-card q-mb-md">
      <q-card-section class="row q-col-gutter-sm items-center">
        <div class="col-auto"><q-input v-model="from" type="date" outlined dense stack-label label="De" @update:model-value="reload" /></div>
        <div class="col-auto"><q-input v-model="to" type="date" outlined dense stack-label label="Até" @update:model-value="reload" /></div>
        <div class="col-auto">
          <q-select v-model="entity" :options="entities" clearable outlined dense label="Tipo" style="min-width: 180px" @update:model-value="reload" />
        </div>
        <div class="col-auto">
          <q-select v-model="userId" :options="users" emit-value map-options clearable outlined dense label="Quem fez" style="min-width: 170px" @update:model-value="reload" />
        </div>
        <div class="col-auto">
          <q-input v-model="search" outlined dense clearable debounce="400" placeholder="Buscar pelo nome" @update:model-value="reload">
            <template #prepend><q-icon name="search" /></template>
          </q-input>
        </div>
      </q-card-section>
    </q-card>

    <q-card class="wb-card">
      <q-inner-loading :showing="loading" />
      <div v-if="!loading && !items.length" class="text-center q-pa-xl wb-muted">Nenhum registro no período.</div>
      <q-list separator>
        <q-expansion-item v-for="i in items" :key="i.id" :disable="isDelete || !i.details" expand-icon-toggle :hide-expand-icon="isDelete || !i.details">
          <template #header>
            <q-item-section avatar>
              <q-avatar :color="isDelete ? 'red-1' : 'deep-purple-1'" :text-color="isDelete ? 'negative' : 'primary'" :icon="isDelete ? 'delete' : 'edit'" />
            </q-item-section>
            <q-item-section>
              <q-item-label>
                <span class="text-weight-medium">{{ i.entity }}</span>
                <span v-if="i.label"> “{{ i.label }}”</span>
                <span v-if="i.entityId" class="wb-muted"> · nº {{ i.entityId }}</span>
              </q-item-label>
              <q-item-label caption>{{ i.userName || 'Usuário removido' }} · {{ fmt(i.createdAt) }}</q-item-label>
            </q-item-section>
          </template>
          <q-card-section v-if="i.details" class="q-pt-none">
            <div class="text-caption wb-muted q-mb-xs">Dados enviados na alteração</div>
            <div v-for="(v, k) in i.details" :key="k" class="row text-body2 detail">
              <div class="col-4 col-md-3 wb-muted">{{ k }}</div>
              <div class="col">{{ show(v) }}</div>
            </div>
          </q-card-section>
        </q-expansion-item>
      </q-list>
      <div v-if="total > pageSize" class="row justify-center q-pa-md">
        <q-pagination v-model="page" :max="Math.ceil(total / pageSize)" :max-pages="7" direction-links @update:model-value="load" />
      </div>
    </q-card>
  </q-page>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { fmtDateTime as fmt, todayStr } from '@/utils/dates';

const props = defineProps({ action: { type: String, default: 'DELETE' } });
const $q = useQuasar();
const isDelete = computed(() => props.action === 'DELETE');
const items = ref([]);
const total = ref(0);
const page = ref(1);
const pageSize = ref(50);
const loading = ref(false);
const entities = ref([]);
const users = ref([]);
const entity = ref(null);
const userId = ref(null);
const search = ref('');
const now = new Date();
const from = ref(todayStr(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29)));
const to = ref(todayStr(now));
const show = (v) => (v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : typeof v === 'boolean' ? (v ? 'sim' : 'não') : String(v));

async function load() {
  loading.value = true;
  try {
    const { data } = await api.get('/audit-logs', {
      params: { action: props.action, from: from.value || undefined, to: to.value || undefined, entity: entity.value || undefined, userId: userId.value || undefined, search: search.value || undefined, page: page.value },
    });
    items.value = data.items;
    total.value = data.total;
    pageSize.value = data.pageSize;
    entities.value = data.entities;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loading.value = false;
  }
}
function reload() {
  page.value = 1;
  load();
}
// Exclusões e alterações usam a mesma tela: ao trocar de uma para outra, recarrega.
watch(() => props.action, () => {
  entity.value = null;
  reload();
});
onMounted(async () => {
  load();
  try {
    users.value = (await api.get('/users/directory')).data.map((u) => ({ value: u.id, label: u.name }));
  } catch {
    /* filtro opcional */
  }
});
</script>

<style scoped>
.detail { padding: 2px 0; border-bottom: 1px dashed #eeecf4; word-break: break-word; }
</style>
