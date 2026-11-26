<template>
  <q-page padding>
    <!-- Cabeçalho com filtros -->
    <q-card class="wb-card q-mb-md">
      <q-card-section class="row items-center q-col-gutter-md">
        <div class="col-12 col-lg">
          <div class="text-caption text-primary text-weight-bold text-uppercase">{{ auth.user?.tenant?.name }}</div>
          <h2 class="wb-page-title q-mt-xs">{{ greeting }}, {{ auth.user?.name }}</h2>
          <div class="wb-muted">{{ data?.scope === 'mine' ? 'Seus indicadores no período escolhido' : 'Indicadores do atendimento no período escolhido' }}</div>
        </div>
        <div class="col-12 col-lg-auto">
          <div class="row q-col-gutter-sm items-center">
            <div class="col-6 col-sm-auto"><q-input v-model="from" type="date" outlined dense stack-label label="De" /></div>
            <div class="col-6 col-sm-auto"><q-input v-model="to" type="date" outlined dense stack-label label="Até" /></div>
            <div class="col-12 col-sm-auto">
              <q-select v-model="connectionId" :options="connOptions" emit-value map-options outlined dense label="Canal" style="min-width: 170px" />
            </div>
            <div class="col-auto"><q-btn unelevated color="primary" icon="refresh" label="Gerar" :loading="loading" @click="load" /></div>
            <div v-if="auth.can('ADMIN')" class="col-auto"><q-btn outline color="primary" icon="more_horiz" label="Ações em massa" @click="bulk = true" /></div>
          </div>
        </div>
      </q-card-section>
    </q-card>

    <q-banner v-if="error" class="bg-red-1 text-negative rounded-borders q-mb-md">{{ error }}</q-banner>

    <!-- Indicadores do período -->
    <div class="row q-col-gutter-md q-mb-md">
      <div v-for="c in mainCards" :key="c.label" class="col-6 col-md-3">
        <q-card class="wb-card full-height">
          <q-card-section class="row items-center no-wrap">
            <div class="kpi-icon q-mr-md" :style="{ color: c.color, background: `color-mix(in srgb, ${c.color} 13%, transparent)` }"><q-icon :name="c.icon" size="24px" /></div>
            <div class="col">
              <div class="text-caption text-uppercase text-weight-bold wb-muted kpi-label">{{ c.label }}</div>
              <q-skeleton v-if="!data" type="text" width="70px" height="34px" />
              <div v-else class="text-h5 text-weight-bold">{{ c.value }}</div>
              <div v-if="c.hint && data" class="text-caption wb-muted">{{ c.hint }}</div>
            </div>
          </q-card-section>
        </q-card>
      </div>
    </div>
    <div class="row q-col-gutter-md q-mb-md">
      <div v-for="c in timeCards" :key="c.label" class="col-6 col-md-3">
        <q-card class="wb-card full-height">
          <q-card-section class="row items-center no-wrap">
            <div class="kpi-icon q-mr-md" :style="{ color: c.color, background: `color-mix(in srgb, ${c.color} 13%, transparent)` }"><q-icon :name="c.icon" size="24px" /></div>
            <div class="col">
              <div class="text-caption text-uppercase text-weight-bold wb-muted kpi-label">{{ c.label }}</div>
              <q-skeleton v-if="!data" type="text" width="70px" height="34px" />
              <div v-else class="text-h6 text-weight-bold">{{ c.value }}</div>
              <div v-if="c.hint && data" class="text-caption wb-muted">{{ c.hint }}</div>
            </div>
          </q-card-section>
        </q-card>
      </div>
    </div>

    <!-- Por canal, tipo e fila -->
    <div class="row q-col-gutter-md q-mb-md">
      <div v-for="g in groupCharts" :key="g.title" class="col-12 col-md-4">
        <q-card class="wb-card full-height">
          <q-card-section class="row items-center no-wrap q-pb-none">
            <q-icon :name="g.icon" size="20px" color="primary" class="q-mr-sm" />
            <div class="text-subtitle1 text-weight-bold">{{ g.title }}</div>
          </q-card-section>
          <q-card-section>
            <VizChart v-if="g.rows.length" type="bar" :rows="g.rows" x="nome" :series="['total']" :labels="{ total: 'Atendimentos' }" :height="210" />
            <div v-else class="empty column flex-center wb-muted"><q-icon name="bar_chart" size="36px" />Sem dados no período</div>
          </q-card-section>
        </q-card>
      </div>
    </div>

    <!-- Evolução e agora -->
    <div class="row q-col-gutter-md">
      <div class="col-12 col-lg-8">
        <q-card class="wb-card full-height">
          <q-card-section class="row items-center">
            <div class="col text-subtitle1 text-weight-bold">Atendimentos por dia</div>
            <q-btn v-if="auth.can('SUPERVISOR')" flat dense no-caps color="primary" label="Ver relatório" to="/relatorios/atendimentos-por-dia" />
          </q-card-section>
          <q-card-section class="q-pt-none">
            <VizChart v-if="data" type="line" :rows="data.series" x="dia" :series="['abertos', 'encerrados']" :labels="{ abertos: 'Abertos', encerrados: 'Encerrados' }" :x-format="fmtDay" :height="230" />
          </q-card-section>
        </q-card>
      </div>
      <div class="col-12 col-lg-4 column q-gutter-y-md">
        <q-card class="wb-card">
          <q-card-section class="text-subtitle1 text-weight-bold">Agora</q-card-section>
          <q-list dense class="q-pb-sm">
            <q-item v-for="n in nowItems" :key="n.label" clickable :to="n.to">
              <q-item-section avatar><q-icon :name="n.icon" color="primary" /></q-item-section>
              <q-item-section>{{ n.label }}</q-item-section>
              <q-item-section side><span class="text-weight-bold text-dark">{{ n.value ?? '—' }}</span></q-item-section>
            </q-item>
          </q-list>
        </q-card>
        <q-card v-if="data?.scope === 'tenant'" class="wb-card">
          <q-card-section class="text-subtitle1 text-weight-bold">Quem mais encerrou</q-card-section>
          <q-list dense class="q-pb-sm">
            <q-item v-for="(a, i) in data.agents" :key="a.nome">
              <q-item-section avatar class="text-weight-bold wb-muted">{{ i + 1 }}º</q-item-section>
              <q-item-section>{{ a.nome }}</q-item-section>
              <q-item-section side class="text-right">
                <div class="text-weight-bold text-dark">{{ a.encerrados }}</div>
                <div v-if="a.nota" class="text-caption"><q-icon name="star" color="amber-8" /> {{ fmtValue(a.nota, 'rating') }}</div>
              </q-item-section>
            </q-item>
          </q-list>
        </q-card>
      </div>
    </div>

    <BulkActionsDialog v-model="bulk" @done="load" />
  </q-page>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { api, errorMessage } from '@/api';
import { useAuth } from '@/stores/auth';
import { getSocket } from '@/socket';
import VizChart from '@/components/VizChart.vue';
import BulkActionsDialog from '@/components/BulkActionsDialog.vue';
import { fmtDay, fmtDuration, fmtValue } from '@/utils/format';
import { todayStr } from '@/utils/dates';

const auth = useAuth();
const today = new Date();
const from = ref(todayStr(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6)));
const to = ref(todayStr(today));
const connectionId = ref(null);
const connOptions = ref([{ value: null, label: 'Todos os canais' }]);
const data = ref(null);
const loading = ref(false);
const error = ref('');
const bulk = ref(false);
const greeting = computed(() => {
  const h = new Date().getHours();
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
});
const k = computed(() => data.value?.kpis ?? {});
const n = (v) => fmtValue(v ?? 0, 'number');
const pct = (part, total) => (total ? `${Math.round((part / total) * 100)}% do total` : '');
const mainCards = computed(() => [
  { label: 'Total de atendimentos', value: n(k.value.total), icon: 'groups', color: '#2a78d6', hint: `${n(k.value.encerrados)} encerrados` },
  { label: 'Ativo', value: n(k.value.ativo), icon: 'call_made', color: '#1f9d6b', hint: pct(k.value.ativo, k.value.total) || 'A empresa começou a conversa' },
  { label: 'Receptivo', value: n(k.value.receptivo), icon: 'call_received', color: '#0e8fb0', hint: pct(k.value.receptivo, k.value.total) || 'O cliente começou a conversa' },
  { label: 'Novos contatos', value: n(k.value.novosContatos), icon: 'person_add', color: '#6d4df2' },
]);
const timeCards = computed(() => [
  { label: 'Tempo médio de atendimento', value: fmtDuration(k.value.resolucao), icon: 'schedule', color: '#d9822b', hint: 'Da abertura ao encerramento' },
  { label: 'Tempo médio da 1ª resposta', value: fmtDuration(k.value.primeiraResposta), icon: 'hourglass_bottom', color: '#c2417a', hint: 'Até um atendente responder' },
  { label: 'Nota dos clientes', value: k.value.nota ? `${fmtValue(k.value.nota, 'rating')} ★` : '—', icon: 'star', color: '#c99a00', hint: `${n(k.value.avaliacoes)} avaliações` },
  { label: 'Mensagens guardadas', value: n(k.value.mensagensGuardadas), icon: 'inventory_2', color: '#3d4556', hint: `${n(k.value.recebidas)} recebidas · ${n(k.value.enviadas)} enviadas no período` },
]);
const groupCharts = computed(() => [
  { title: 'Atendimento por canal', icon: 'smartphone', rows: data.value?.byConnection ?? [] },
  { title: 'Atendimento por tipo de canal', icon: 'hub', rows: data.value?.byType ?? [] },
  { title: 'Atendimento por fila', icon: 'alt_route', rows: data.value?.byQueue ?? [] },
]);
const nowItems = computed(() => [
  { label: 'Aguardando atendimento', value: k.value.aguardando, icon: 'hourglass_top', to: '/atendimento' },
  { label: 'Em atendimento', value: k.value.emAtendimento, icon: 'forum', to: '/atendimento' },
  { label: 'Com chatbot', value: k.value.chatbot, icon: 'smart_toy', to: '/atendimento' },
  { label: 'Agendamentos hoje', value: k.value.agendamentosHoje, icon: 'event', to: '/agenda/recepcao' },
  { label: 'Tarefas atrasadas', value: k.value.tarefasAtrasadas, icon: 'assignment_late', to: '/tarefas' },
]);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    data.value = (await api.get('/dashboard', { params: { from: from.value, to: to.value, connectionId: connectionId.value || undefined } })).data;
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}

let timer = null;
const refresh = () => {
  clearTimeout(timer);
  timer = setTimeout(load, 3000);
};
const socket = getSocket();
onMounted(async () => {
  load();
  auth.refreshMe().catch(() => {});
  socket.on('ticket:update', refresh);
  socket.on('tickets:bulk', refresh);
  try {
    connOptions.value = [{ value: null, label: 'Todos os canais' }, ...(await api.get('/connections')).data.map((c) => ({ value: c.id, label: c.name }))];
  } catch {
    /* atendente pode não ver as conexões; o filtro fica só com "Todos" */
  }
});
onBeforeUnmount(() => {
  socket.off('ticket:update', refresh);
  socket.off('tickets:bulk', refresh);
  clearTimeout(timer);
});
</script>

<style scoped>
.kpi-icon { width: 48px; height: 48px; border-radius: 14px; display: flex; align-items: center; justify-content: center; flex: none; }
.kpi-label { letter-spacing: 0.04em; font-size: 11px; }
.empty { height: 210px; gap: 6px; }
</style>
