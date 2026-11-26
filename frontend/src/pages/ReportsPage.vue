<template>
  <q-page padding>
    <div class="row items-center q-mb-md q-col-gutter-sm">
      <div class="col-12 col-md">
        <h2 class="wb-page-title">Relatórios</h2>
        <div class="wb-muted">Escolha um relatório. Todos podem ser filtrados por período, exportados em planilha e impressos.</div>
      </div>
      <div class="col-auto">
        <q-input v-model="search" outlined dense clearable placeholder="Buscar relatório" style="min-width: 240px">
          <template #prepend><q-icon name="search" /></template>
        </q-input>
      </div>
    </div>

    <div v-if="extras.length && !search" class="q-mb-lg">
      <div class="text-subtitle1 text-weight-bold q-mb-sm">Avaliações e registros</div>
      <div class="row q-col-gutter-md">
        <div v-for="e in extras" :key="e.path" class="col-12 col-sm-6 col-lg-4">
          <q-card class="wb-card report full-height cursor-pointer" tabindex="0" @click="router.push(e.path)" @keyup.enter="router.push(e.path)">
            <q-card-section class="row no-wrap items-start">
              <q-icon :name="e.icon" size="22px" color="primary" class="q-mr-md q-mt-xs" />
              <div class="col">
                <div class="text-weight-medium">{{ e.label }}</div>
                <div class="text-caption wb-muted">{{ e.desc }}</div>
              </div>
            </q-card-section>
          </q-card>
        </div>
      </div>
    </div>

    <div v-for="g in groups" :key="g.name" class="q-mb-lg">
      <div class="text-subtitle1 text-weight-bold q-mb-sm">{{ g.name }}</div>
      <div class="row q-col-gutter-md">
        <div v-for="r in g.items" :key="r.key" class="col-12 col-sm-6 col-lg-4">
          <q-card
            class="wb-card report full-height"
            :class="{ 'cursor-pointer': r.available, soon: !r.available }"
            :tabindex="r.available ? 0 : -1"
            @click="open(r)"
            @keyup.enter="open(r)"
          >
            <q-card-section class="row no-wrap items-start">
              <q-icon :name="icons[g.name] || 'insights'" size="22px" :color="r.available ? 'primary' : 'grey-5'" class="q-mr-md q-mt-xs" />
              <div class="col">
                <div class="text-weight-medium">{{ r.title }}</div>
                <div class="text-caption wb-muted">{{ r.description }}</div>
                <q-badge v-if="!r.available" outline color="grey-7" class="q-mt-sm" :label="`Chega na Etapa ${r.comingInStage}`" />
              </div>
            </q-card-section>
          </q-card>
        </div>
      </div>
    </div>
    <div v-if="loaded && !groups.length" class="text-center q-pa-xl wb-muted">Nenhum relatório encontrado.</div>
  </q-page>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useQuasar } from 'quasar';
import { childrenOf } from '@/menu';
import { useAuth } from '@/stores/auth';
import { api, errorMessage } from '@/api';

const $q = useQuasar();
const router = useRouter();
const auth = useAuth();
// Telas ligadas a Relatórios no mapa de telas (avaliações, distribuição, registros), exceto as que dependem da Etapa 9.
const extras = computed(() => childrenOf('/relatorios').filter((e) => e.page && (!e.role || auth.can(e.role)) && !e.props?.reportKey?.includes('chamadas')));
const catalog = ref([]);
const loaded = ref(false);
const search = ref('');
const icons = { Atendimento: 'forum', Mensagens: 'chat', Contatos: 'contacts', 'CRM e tarefas': 'view_kanban', Agenda: 'event', 'Automação e envios': 'bolt', 'Canais e marketing': 'campaign' };
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const groups = computed(() => {
  const term = norm(search.value || '');
  const list = catalog.value.filter((r) => !term || norm(`${r.title} ${r.description} ${r.category}`).includes(term));
  const out = [];
  for (const r of list) {
    let g = out.find((x) => x.name === r.category);
    if (!g) out.push((g = { name: r.category, items: [] }));
    g.items.push(r);
  }
  return out;
});
function open(r) {
  if (r.available) router.push(`/relatorios/${r.key}`);
}
onMounted(async () => {
  try {
    catalog.value = (await api.get('/reports')).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loaded.value = true;
  }
});
</script>

<style scoped>
.report { transition: box-shadow 0.15s; }
.report:not(.soon):hover, .report:not(.soon):focus-visible { box-shadow: 0 4px 16px rgba(80, 60, 160, 0.14); outline: none; }
.soon { opacity: 0.7; }
</style>
