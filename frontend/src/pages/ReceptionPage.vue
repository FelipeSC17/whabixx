<template>
  <q-page padding>
    <div class="row items-center q-mb-md q-col-gutter-sm">
      <div class="col-12 col-lg">
        <h2 class="wb-page-title">Recepção</h2>
        <div class="wb-muted">Marque a chegada de quem tem horário e acompanhe a fila do dia</div>
      </div>
      <div class="col-auto">
        <q-input v-model="date" type="date" outlined dense label="Dia" stack-label @update:model-value="load" />
      </div>
      <div class="col-auto">
        <q-btn color="primary" unelevated icon="add" label="Encaixe" @click="openNew" />
      </div>
    </div>

    <div class="row q-col-gutter-md q-mb-md">
      <div v-for="k in kpis" :key="k.label" class="col-6 col-sm-3">
        <q-card class="wb-card"><q-card-section>
          <div class="text-caption wb-muted">{{ k.label }}</div>
          <div class="text-h5 text-weight-bold" :class="k.cls">{{ k.value }}</div>
        </q-card-section></q-card>
      </div>
    </div>

    <q-card class="wb-card">
      <div v-if="!day?.items.length" class="text-center q-pa-xl wb-muted">Nenhum agendamento neste dia.</div>
      <q-list separator>
        <q-item v-for="a in day?.items || []" :key="a.id" class="q-py-md" :class="{ 'row-now': isNow(a) }">
          <q-item-section side class="time">
            <div class="text-subtitle1 text-weight-bold text-dark">{{ fmtTime(a.startAt) }}</div>
            <div class="text-caption">até {{ fmtTime(a.endAt) }}</div>
          </q-item-section>
          <q-item-section>
            <q-item-label class="text-weight-medium">{{ a.contact?.name || 'Sem contato' }}</q-item-label>
            <q-item-label caption>{{ a.title }}<span v-if="a.user"> · {{ a.user.name }}</span><span v-if="a.contact"> · {{ fmtAddress(a.contact.number) }}</span></q-item-label>
            <q-item-label v-if="a.notes" caption class="notes">{{ a.notes }}</q-item-label>
          </q-item-section>
          <q-item-section side>
            <div class="row items-center q-gutter-xs no-wrap">
              <q-badge :color="apptStatus[a.status].color" :label="apptStatus[a.status].label" class="q-mr-sm" />
              <q-btn v-if="['SCHEDULED', 'CONFIRMED'].includes(a.status)" unelevated dense no-caps color="teal" icon="how_to_reg" label="Chegou" @click="setStatus(a, 'CHECKED_IN')" />
              <q-btn v-if="a.status === 'CHECKED_IN'" unelevated dense no-caps color="positive" icon="task_alt" label="Atendido" @click="setStatus(a, 'DONE')" />
              <q-btn flat round dense icon="more_vert" :aria-label="`Mais opções de ${a.contact?.name || a.title}`">
                <q-menu auto-close>
                  <q-list dense style="min-width: 170px">
                    <q-item v-for="(s, key) in apptStatus" :key="key" clickable :disable="a.status === key" @click="setStatus(a, key)">
                      <q-item-section avatar><q-icon :name="s.icon" :color="s.color" /></q-item-section>
                      <q-item-section>{{ s.label }}</q-item-section>
                    </q-item>
                    <q-separator />
                    <q-item clickable @click="openAppt(a)"><q-item-section avatar><q-icon name="edit" /></q-item-section><q-item-section>Editar</q-item-section></q-item>
                  </q-list>
                </q-menu>
              </q-btn>
            </div>
          </q-item-section>
        </q-item>
      </q-list>
    </q-card>

    <AppointmentDialog v-model="dialog" :appointment="current" :users="users" @saved="load" />
  </q-page>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { fmtAddress } from '@/utils/format';
import { getSocket } from '@/socket';
import AppointmentDialog from '@/components/AppointmentDialog.vue';
import { apptStatus, fmtTime, parseDay, todayStr } from '@/utils/dates';

const $q = useQuasar();
const date = ref(todayStr());
const day = ref(null);
const users = ref([]);
const dialog = ref(false);
const current = ref(null);
const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });

const kpis = computed(() => {
  const s = day.value?.summary;
  const b = s?.byStatus ?? {};
  return [
    { label: 'Agendados', value: s ? s.total - (b.CANCELED || 0) : '—' },
    { label: 'Aguardando', value: s ? (b.SCHEDULED || 0) + (b.CONFIRMED || 0) : '—' },
    { label: 'Chegaram / atendidos', value: s ? (b.CHECKED_IN || 0) + (b.DONE || 0) : '—', cls: 'text-positive' },
    { label: 'Faltas', value: s ? b.NO_SHOW || 0 : '—', cls: 'text-warning' },
  ];
});
const isNow = (a) => {
  const n = Date.now();
  return new Date(a.startAt).getTime() <= n && new Date(a.endAt).getTime() > n && a.status !== 'CANCELED';
};

async function load() {
  try {
    day.value = (await api.get('/agenda/day', { params: { date: date.value } })).data;
  } catch (e) {
    fail(e);
  }
}
async function setStatus(a, status) {
  try {
    await api.post(`/appointments/${a.id}/status`, { status });
    load();
  } catch (e) {
    fail(e);
  }
}
function openNew() {
  const start = date.value === todayStr() ? new Date() : parseDay(date.value);
  if (date.value === todayStr()) start.setMinutes(Math.ceil(start.getMinutes() / 15) * 15, 0, 0);
  else start.setHours(9, 0, 0, 0);
  current.value = { startAt: start, title: 'Encaixe', reminderHours: 0 };
  dialog.value = true;
}
function openAppt(a) {
  current.value = a;
  dialog.value = true;
}

let timer = null;
const refresh = () => {
  clearTimeout(timer);
  timer = setTimeout(load, 500);
};
const socket = getSocket();
onMounted(async () => {
  try {
    users.value = (await api.get('/users/directory')).data;
  } catch (e) {
    fail(e);
  }
  load();
  socket.on('appointment:update', refresh);
});
onBeforeUnmount(() => {
  socket.off('appointment:update', refresh);
  clearTimeout(timer);
});
</script>

<style scoped>
.time { min-width: 76px; align-items: flex-start; }
.row-now { background: #f1ecff; }
.notes { white-space: pre-wrap; }
</style>
