<template>
  <q-page padding>
    <div class="row items-center q-mb-sm no-print">
      <q-btn v-if="!reportKey" flat dense no-caps icon="arrow_back" label="Relatórios" to="/relatorios" />
    </div>
    <div class="row items-start q-mb-md q-col-gutter-sm">
      <div class="col-12 col-md">
        <h2 class="wb-page-title">{{ report?.title || 'Relatório' }}</h2>
        <div class="wb-muted">{{ report?.description }}</div>
        <div v-if="report?.period" class="text-caption wb-muted print-only">Período: {{ fmtDay(report.period.from) }} a {{ fmtDay(report.period.to) }}</div>
      </div>
      <div v-if="report?.available" class="col-auto no-print">
        <q-btn outline color="primary" icon="download" label="Planilha" class="q-mr-sm" :disable="!report.rows.length" @click="exportCsv" />
        <q-btn flat color="primary" icon="print" label="Imprimir" @click="print" />
      </div>
    </div>

    <q-card v-if="report && !report.available" class="wb-card">
      <q-card-section class="text-center q-pa-xl">
        <q-icon name="schedule" size="40px" color="grey-6" />
        <div class="text-h6 q-mt-sm">Chega na Etapa {{ report.comingInStage }}</div>
        <div class="wb-muted">Este relatório depende de canais que ainda vão ser ligados ao Whabixx.</div>
      </q-card-section>
    </q-card>

    <template v-else>
      <!-- Filtros: todos numa linha, acima dos resultados -->
      <q-card v-if="report?.filters?.length" class="wb-card q-mb-md no-print">
        <q-card-section class="row q-col-gutter-sm items-center">
          <template v-if="has('period')">
            <div class="col-auto">
              <q-select v-model="preset" :options="presets" emit-value map-options outlined dense label="Período" style="min-width: 160px" @update:model-value="applyPreset" />
            </div>
            <div class="col-auto"><q-input v-model="from" type="date" outlined dense stack-label label="De" @update:model-value="custom" /></div>
            <div class="col-auto"><q-input v-model="to" type="date" outlined dense stack-label label="Até" @update:model-value="custom" /></div>
          </template>
          <div v-if="has('queue')" class="col-auto">
            <q-select v-model="queueId" :options="opts.queues" emit-value map-options clearable outlined dense label="Fila" style="min-width: 150px" @update:model-value="load" />
          </div>
          <div v-if="has('user')" class="col-auto">
            <q-select v-model="userId" :options="opts.users" emit-value map-options clearable outlined dense label="Pessoa" style="min-width: 160px" @update:model-value="load" />
          </div>
          <div v-if="has('connection')" class="col-auto">
            <q-select v-model="connectionId" :options="opts.connections" emit-value map-options clearable outlined dense label="Conexão" style="min-width: 150px" @update:model-value="load" />
          </div>
          <div v-if="has('pipeline')" class="col-auto">
            <q-select v-model="pipelineId" :options="opts.pipelines" emit-value map-options clearable outlined dense label="Funil" style="min-width: 150px" @update:model-value="load" />
          </div>
          <div v-if="has('sla')" class="col-auto">
            <q-input v-model.number="slaMinutes" type="number" min="1" max="1440" outlined dense label="Prazo (min)" style="width: 120px" debounce="500" @update:model-value="load" />
          </div>
          <q-space />
          <q-inner-loading :showing="loading" />
        </q-card-section>
      </q-card>

      <q-banner v-if="error" class="bg-red-1 text-negative rounded-borders q-mb-md">{{ error }}</q-banner>

      <div v-if="report?.kpis?.length" class="row q-col-gutter-md q-mb-md">
        <div v-for="k in report.kpis" :key="k.label" class="col-6 col-sm-4 col-md-3">
          <q-card class="wb-card"><q-card-section>
            <div class="text-caption wb-muted">{{ k.label }}</div>
            <div class="text-h5 text-weight-bold">{{ fmtValue(k.value, k.type || (typeof k.value === 'number' ? 'number' : 'text')) }}</div>
          </q-card-section></q-card>
        </div>
      </div>

      <q-card v-if="report?.chart && report.rows.length" class="wb-card q-mb-md">
        <q-card-section>
          <VizChart
            :type="report.chart.type"
            :rows="chartRows"
            :x="report.chart.x"
            :series="report.chart.series.slice(0, 3)"
            :labels="labels"
            :format="(v, s) => fmtValue(v, colType(s))"
            :x-format="(v) => fmtValue(v, colType(report.chart.x) === 'date' ? 'date' : 'text')"
          />
          <div v-if="chartRows.length < report.rows.length" class="text-caption wb-muted q-mt-xs">O gráfico mostra os {{ chartRows.length }} primeiros; a tabela abaixo tem tudo.</div>
        </q-card-section>
      </q-card>

      <q-card v-if="report" class="wb-card">
        <q-table
          :rows="report.rows"
          :columns="tableColumns"
          row-key="__i"
          flat
          dense
          :pagination="{ rowsPerPage: 25 }"
          :rows-per-page-options="[25, 50, 100, 0]"
          no-data-label="Nada no período escolhido"
          class="report-table"
        />
      </q-card>
    </template>
  </q-page>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { api, errorMessage } from '@/api';
import VizChart from '@/components/VizChart.vue';
import { downloadCsv, fmtDay, fmtValue } from '@/utils/format';
import { todayStr } from '@/utils/dates';

const props = defineProps({ reportKey: { type: String, default: '' } });
const route = useRoute();
const key = computed(() => props.reportKey || route.params.key);
const report = ref(null);
const loading = ref(false);
const error = ref('');
const opts = ref({ queues: [], users: [], connections: [], pipelines: [] });
const preset = ref('30');
const from = ref('');
const to = ref('');
const queueId = ref(null);
const userId = ref(null);
const connectionId = ref(null);
const pipelineId = ref(null);
const slaMinutes = ref(15);

const presets = [
  { value: '1', label: 'Hoje' },
  { value: '7', label: 'Últimos 7 dias' },
  { value: '30', label: 'Últimos 30 dias' },
  { value: 'month', label: 'Este mês' },
  { value: 'last-month', label: 'Mês passado' },
  { value: '90', label: 'Últimos 90 dias' },
  { value: 'custom', label: 'Personalizado' },
];
const shift = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
function applyPreset(p) {
  const now = new Date();
  if (p === 'month') {
    from.value = todayStr(new Date(now.getFullYear(), now.getMonth(), 1));
    to.value = todayStr(now);
  } else if (p === 'last-month') {
    from.value = todayStr(new Date(now.getFullYear(), now.getMonth() - 1, 1));
    to.value = todayStr(new Date(now.getFullYear(), now.getMonth(), 0));
  } else if (p !== 'custom') {
    from.value = todayStr(shift(now, -(Number(p) - 1)));
    to.value = todayStr(now);
  }
  load();
}
function custom() {
  preset.value = 'custom';
  if (from.value && to.value) load();
}
const has = (f) => report.value?.filters?.includes(f);
const colType = (k) => report.value?.columns.find((c) => c.key === k)?.type;
const labels = computed(() => Object.fromEntries((report.value?.columns ?? []).map((c) => [c.key, c.label])));
const chartRows = computed(() => (report.value?.rows ?? []).slice(0, report.value?.chart?.type === 'line' ? 400 : 40));
const tableColumns = computed(() =>
  (report.value?.columns ?? []).map((c) => ({
    name: c.key,
    label: c.label,
    field: c.key,
    align: !c.type || c.type === 'text' ? 'left' : 'right',
    sortable: true,
    format: (v) => fmtValue(v, c.type),
  })),
);

async function loadOptions(filters) {
  const jobs = [];
  if (filters.includes('queue')) jobs.push(api.get('/queues').then((r) => (opts.value.queues = r.data.map((q) => ({ value: q.id, label: q.name })))));
  if (filters.includes('user')) jobs.push(api.get('/users/directory').then((r) => (opts.value.users = r.data.map((u) => ({ value: u.id, label: u.name })))));
  if (filters.includes('connection')) jobs.push(api.get('/connections').then((r) => (opts.value.connections = r.data.map((c) => ({ value: c.id, label: c.name })))));
  if (filters.includes('pipeline')) jobs.push(api.get('/pipelines').then((r) => (opts.value.pipelines = r.data.map((p) => ({ value: p.id, label: p.name })))));
  await Promise.allSettled(jobs);
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const params = {
      from: from.value || undefined, to: to.value || undefined, queueId: queueId.value || undefined, userId: userId.value || undefined,
      connectionId: connectionId.value || undefined, pipelineId: pipelineId.value || undefined, slaMinutes: slaMinutes.value || undefined,
    };
    const first = !report.value;
    const { data } = await api.get(`/reports/${key.value}`, { params });
    data.rows = (data.rows ?? []).map((r, i) => ({ ...r, __i: i }));
    report.value = data;
    if (data.period && !from.value) {
      from.value = data.period.from;
      to.value = data.period.to;
    }
    if (first) loadOptions(data.filters ?? []);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}
function exportCsv() {
  const period = report.value.period ? `_${report.value.period.from}_a_${report.value.period.to}` : '';
  downloadCsv(`${key.value}${period}.csv`, report.value.columns, report.value.rows);
}
const print = () => window.print();

watch(key, () => {
  report.value = null;
  from.value = '';
  to.value = '';
  preset.value = '30';
  load();
});
onMounted(load);
</script>

<style scoped>
.print-only { display: none; }
@media print {
  .print-only { display: block; }
  .no-print { display: none !important; }
}
.report-table :deep(th) { font-weight: 600; }
</style>
