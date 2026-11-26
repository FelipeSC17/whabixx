<template>
  <q-page padding>
    <div class="row items-end q-mb-md q-col-gutter-sm">
      <div class="col-12 col-md">
        <h2 class="wb-page-title">Olá, {{ firstName }}</h2>
        <div class="wb-muted">{{ data?.scope === 'mine' ? 'Seus números' : 'Como está o atendimento' }} · {{ auth.user?.tenant?.name }}</div>
      </div>
      <div class="col-auto">
        <q-btn-toggle v-model="days" unelevated no-caps toggle-color="primary" color="white" text-color="grey-8" class="period" :options="periods" @update:model-value="load" />
      </div>
    </div>

    <q-banner v-if="error" class="bg-red-1 text-negative rounded-borders q-mb-md">{{ error }}</q-banner>

    <!-- Agora -->
    <div class="text-overline wb-muted">Agora</div>
    <div class="row q-col-gutter-md q-mb-md">
      <div v-for="k in nowCards" :key="k.label" class="col-6 col-md-3">
        <q-card class="wb-card kpi cursor-pointer" v-ripple tabindex="0" @click="router.push(k.to)" @keyup.enter="router.push(k.to)">
          <q-card-section>
            <div class="row items-center no-wrap">
              <q-icon :name="k.icon" size="20px" color="primary" class="q-mr-sm" />
              <div class="text-caption wb-muted">{{ k.label }}</div>
            </div>
            <div class="text-h4 text-weight-bold q-mt-xs">{{ k.value ?? '—' }}</div>
          </q-card-section>
        </q-card>
      </div>
    </div>

    <!-- Período -->
    <div class="text-overline wb-muted">{{ periodLabel }}</div>
    <div class="row q-col-gutter-md q-mb-md">
      <div v-for="k in periodCards" :key="k.label" class="col-6 col-sm-4 col-lg-2">
        <q-card class="wb-card full-height">
          <q-card-section>
            <div class="text-caption wb-muted">{{ k.label }}</div>
            <div class="text-h5 text-weight-bold">{{ k.value }}</div>
            <div v-if="k.hint" class="text-caption wb-muted">{{ k.hint }}</div>
          </q-card-section>
        </q-card>
      </div>
    </div>

    <div class="row q-col-gutter-md">
      <div class="col-12 col-lg-8">
        <q-card class="wb-card full-height">
          <q-card-section class="row items-center">
            <div class="col text-subtitle1 text-weight-medium">Atendimentos por dia</div>
            <q-btn v-if="auth.can('SUPERVISOR')" flat dense no-caps color="primary" label="Ver relatório" to="/relatorios/atendimentos-por-dia" />
          </q-card-section>
          <q-card-section class="q-pt-none">
            <VizChart v-if="data" type="line" :rows="data.series" x="dia" :series="['abertos', 'encerrados']" :labels="{ abertos: 'Abertos', encerrados: 'Encerrados' }" :x-format="fmtDay" :height="230" />
          </q-card-section>
        </q-card>
      </div>
      <div class="col-12 col-lg-4 column q-gutter-y-md">
        <q-card class="wb-card">
          <q-card-section class="text-subtitle1 text-weight-medium">Aguardando por fila</q-card-section>
          <q-list v-if="data?.queues.length" dense class="q-pb-sm">
            <q-item v-for="q in data.queues" :key="q.fila">
              <q-item-section>{{ q.fila }}</q-item-section>
              <q-item-section side><q-badge color="orange-8" :label="q.aguardando" /></q-item-section>
            </q-item>
          </q-list>
          <q-card-section v-else class="q-pt-none wb-muted text-caption">Ninguém esperando. 🎉</q-card-section>
        </q-card>
        <q-card v-if="data?.scope === 'tenant'" class="wb-card">
          <q-card-section class="text-subtitle1 text-weight-medium">Quem mais encerrou</q-card-section>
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
  </q-page>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { api, errorMessage } from '@/api';
import { useAuth } from '@/stores/auth';
import { getSocket } from '@/socket';
import VizChart from '@/components/VizChart.vue';
import { fmtDay, fmtDuration, fmtValue } from '@/utils/format';
import { money } from '@/utils/dates';

const auth = useAuth();
const router = useRouter();
const days = ref(1);
const data = ref(null);
const error = ref('');
const periods = [
  { value: 1, label: 'Hoje' },
  { value: 7, label: '7 dias' },
  { value: 30, label: '30 dias' },
];
const firstName = computed(() => (auth.user?.name || '').split(' ')[0]);
const periodLabel = computed(() => ({ 1: 'Hoje', 7: 'Últimos 7 dias', 30: 'Últimos 30 dias' })[days.value]);
const k = computed(() => data.value?.kpis ?? {});
const nowCards = computed(() => [
  { label: 'Aguardando atendimento', value: k.value.aguardando, icon: 'hourglass_top', to: '/atendimento' },
  { label: 'Em atendimento', value: k.value.emAtendimento, icon: 'forum', to: '/atendimento' },
  { label: 'Agendamentos hoje', value: k.value.agendamentosHoje, icon: 'event', to: '/agenda/recepcao' },
  { label: 'Tarefas atrasadas', value: k.value.tarefasAtrasadas, icon: 'assignment_late', to: '/tarefas' },
]);
const periodCards = computed(() => [
  { label: 'Atendimentos abertos', value: fmtValue(k.value.abertos, 'number'), hint: `${fmtValue(k.value.encerrados, 'number')} encerrados` },
  { label: '1ª resposta (média)', value: fmtDuration(k.value.primeiraResposta), hint: 'De um atendente' },
  { label: 'Tempo até encerrar', value: fmtDuration(k.value.resolucao) },
  { label: 'Nota dos clientes', value: k.value.nota ? `${fmtValue(k.value.nota, 'rating')} ★` : '—', hint: `${k.value.avaliacoes ?? 0} avaliações` },
  { label: 'Mensagens', value: fmtValue(k.value.recebidas, 'number'), hint: `recebidas · ${fmtValue(k.value.enviadas, 'number')} enviadas` },
  { label: 'Vendas ganhas', value: money(k.value.valorGanho), hint: `${money(k.value.valorAberto)} em aberto` },
]);

async function load() {
  error.value = '';
  try {
    data.value = (await api.get('/dashboard', { params: { days: days.value } })).data;
  } catch (e) {
    error.value = errorMessage(e);
  }
}

let timer = null;
const refresh = () => {
  clearTimeout(timer);
  timer = setTimeout(load, 3000);
};
const socket = getSocket();
onMounted(() => {
  load();
  auth.refreshMe().catch(() => {});
  socket.on('ticket:update', refresh);
});
onBeforeUnmount(() => {
  socket.off('ticket:update', refresh);
  clearTimeout(timer);
});
</script>

<style scoped>
.period { border: 1px solid #e2def0; border-radius: 10px; overflow: hidden; }
.kpi { transition: box-shadow 0.15s; }
.kpi:hover, .kpi:focus-visible { box-shadow: 0 4px 16px rgba(80, 60, 160, 0.14); outline: none; }
</style>
