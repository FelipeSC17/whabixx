<template>
  <q-page padding>
    <div class="row items-center q-mb-md q-col-gutter-sm">
      <div class="col-12 col-lg">
        <h2 class="wb-page-title">Relatório do dia</h2>
        <div class="wb-muted">Resumo dos agendamentos: comparecimento, faltas e desempenho por profissional</div>
      </div>
      <div class="col-auto">
        <q-input v-model="date" type="date" outlined dense label="Dia" stack-label @update:model-value="load" />
      </div>
      <div class="col-auto no-print">
        <q-btn outline color="primary" icon="print" label="Imprimir" @click="print" />
      </div>
    </div>

    <template v-if="day">
      <div class="print-only text-h6 q-mb-md">Relatório do dia {{ dayLabel }}</div>
      <div class="row q-col-gutter-md q-mb-md">
        <div v-for="k in kpis" :key="k.label" class="col-6 col-md">
          <q-card class="wb-card"><q-card-section>
            <div class="text-caption wb-muted">{{ k.label }}</div>
            <div class="text-h5 text-weight-bold" :class="k.cls">{{ k.value }}</div>
            <div v-if="k.hint" class="text-caption wb-muted">{{ k.hint }}</div>
          </q-card-section></q-card>
        </div>
      </div>

      <div class="row q-col-gutter-md">
        <div class="col-12 col-md-5">
          <q-card class="wb-card full-height">
            <q-card-section class="text-subtitle1 text-weight-medium">Por situação</q-card-section>
            <q-card-section class="q-pt-none">
              <div v-for="(s, key) in apptStatus" :key="key" class="q-mb-sm">
                <div class="row text-body2"><div class="col">{{ s.label }}</div><div class="text-weight-bold">{{ day.summary.byStatus[key] }}</div></div>
                <q-linear-progress :value="day.summary.total ? day.summary.byStatus[key] / day.summary.total : 0" :color="s.color" rounded size="8px" />
              </div>
            </q-card-section>
          </q-card>
        </div>
        <div class="col-12 col-md-7">
          <q-card class="wb-card full-height">
            <q-card-section class="text-subtitle1 text-weight-medium">Por profissional</q-card-section>
            <q-markup-table flat dense>
              <thead><tr><th class="text-left">Profissional</th><th class="text-right">Agendados</th><th class="text-right">Atendidos</th><th class="text-right">Faltas</th><th class="text-right">Cancelados</th></tr></thead>
              <tbody>
                <tr v-for="p in day.summary.byUser" :key="p.userId ?? 0">
                  <td>{{ p.name }}</td><td class="text-right">{{ p.total }}</td><td class="text-right">{{ p.done }}</td><td class="text-right">{{ p.noShow }}</td><td class="text-right">{{ p.canceled }}</td>
                </tr>
                <tr v-if="!day.summary.byUser.length"><td colspan="5" class="text-center wb-muted">Sem agendamentos</td></tr>
              </tbody>
            </q-markup-table>
          </q-card>
        </div>
      </div>

      <q-card class="wb-card q-mt-md">
        <q-card-section class="text-subtitle1 text-weight-medium">Lista do dia</q-card-section>
        <q-markup-table flat dense>
          <thead><tr><th class="text-left">Horário</th><th class="text-left">Cliente</th><th class="text-left">Serviço</th><th class="text-left">Profissional</th><th class="text-left">Origem</th><th class="text-left">Situação</th></tr></thead>
          <tbody>
            <tr v-for="a in day.items" :key="a.id">
              <td>{{ fmtTime(a.startAt) }}</td>
              <td>{{ a.contact?.name || '—' }}</td>
              <td>{{ a.title }}</td>
              <td>{{ a.user?.name || '—' }}</td>
              <td>{{ a.source === 'link' ? 'Link' : 'Equipe' }}</td>
              <td><q-badge :color="apptStatus[a.status].color" :label="apptStatus[a.status].label" /></td>
            </tr>
            <tr v-if="!day.items.length"><td colspan="6" class="text-center wb-muted">Nenhum agendamento neste dia</td></tr>
          </tbody>
        </q-markup-table>
      </q-card>
    </template>
  </q-page>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { apptStatus, fmtDayLong, fmtTime, parseDay, todayStr } from '@/utils/dates';

const $q = useQuasar();
const date = ref(todayStr());
const day = ref(null);
const dayLabel = computed(() => fmtDayLong(parseDay(date.value)));
const kpis = computed(() => {
  const s = day.value.summary;
  return [
    { label: 'Total', value: s.total, hint: `${s.bySource.link} pelo link · ${s.bySource.manual} pela equipe` },
    { label: 'Atendidos', value: s.byStatus.DONE + s.byStatus.CHECKED_IN, cls: 'text-positive' },
    { label: 'Faltas', value: s.byStatus.NO_SHOW, cls: 'text-warning' },
    { label: 'Cancelados', value: s.byStatus.CANCELED, cls: 'text-negative' },
    { label: 'Comparecimento', value: `${s.attendanceRate}%`, hint: 'Atendidos ÷ agendados (sem cancelados)' },
  ];
});

async function load() {
  try {
    day.value = (await api.get('/agenda/day', { params: { date: date.value } })).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  }
}
const print = () => window.print();
onMounted(load);
</script>

<style scoped>
.print-only { display: none; }
@media print {
  .print-only { display: block; }
  .no-print { display: none; }
}
</style>
