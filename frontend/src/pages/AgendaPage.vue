<template>
  <q-page padding>
    <div class="row items-center q-mb-md q-col-gutter-sm">
      <div class="col-12 col-lg">
        <h2 class="wb-page-title">Agenda</h2>
        <div class="wb-muted">Compromissos da equipe, incluindo os marcados pelos clientes no link de agendamento</div>
      </div>
      <div class="col-auto">
        <q-select v-model="userId" :options="filterOptions" emit-value map-options outlined dense clearable label="Profissional" style="min-width: 180px" @update:model-value="load" />
      </div>
      <div class="col-auto">
        <q-btn flat no-caps color="primary" icon="how_to_reg" label="Recepção" to="/agenda/recepcao" />
        <q-btn v-if="auth.can('SUPERVISOR')" flat no-caps color="primary" icon="add_link" label="Links" to="/agenda/links" />
        <q-btn v-if="auth.can('SUPERVISOR')" flat no-caps color="primary" icon="summarize" label="Relatório do dia" to="/agenda/relatorio-dia" />
      </div>
      <div class="col-auto">
        <q-btn color="primary" unelevated icon="add" label="Agendar" @click="openNew(new Date())" />
      </div>
    </div>

    <div class="row items-center q-mb-sm q-gutter-sm">
      <q-btn flat round dense icon="chevron_left" aria-label="Semana anterior" @click="shift(-7)" />
      <q-btn outline dense no-caps label="Hoje" @click="goToday" />
      <q-btn flat round dense icon="chevron_right" aria-label="Próxima semana" @click="shift(7)" />
      <div class="text-subtitle1 text-weight-medium q-ml-sm">{{ rangeLabel }}</div>
    </div>

    <div class="week">
      <div v-for="d in days" :key="d.key" class="day" :class="{ today: d.isToday }">
        <div class="day-head row items-center no-wrap">
          <div class="col">
            <div class="text-caption text-uppercase wb-muted">{{ d.weekday }}</div>
            <div class="text-h6 day-num">{{ d.num }}</div>
          </div>
          <q-btn flat round dense size="sm" icon="add" :aria-label="`Agendar em ${d.num}`" @click="openNew(d.date)" />
        </div>
        <div
          v-for="a in d.items"
          :key="a.id"
          class="appt cursor-pointer"
          :class="`st-${a.status}`"
          tabindex="0"
          @click="openAppt(a)"
          @keyup.enter="openAppt(a)"
        >
          <div class="text-caption text-weight-bold">{{ fmtTime(a.startAt) }} – {{ fmtTime(a.endAt) }}</div>
          <div class="ellipsis text-weight-medium">{{ a.title }}</div>
          <div v-if="a.contact" class="text-caption ellipsis">{{ a.contact.name }}</div>
          <div class="row items-center no-wrap q-gutter-x-xs">
            <q-badge :color="apptStatus[a.status].color" :label="apptStatus[a.status].label" />
            <span v-if="a.user" class="text-caption ellipsis wb-muted">{{ a.user.name }}</span>
          </div>
        </div>
        <div v-if="!d.items.length" class="text-caption wb-muted q-pa-sm">Livre</div>
      </div>
    </div>

    <AppointmentDialog v-model="dialog" :appointment="current" :users="users" @saved="load" />
  </q-page>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { getSocket } from '@/socket';
import { useAuth } from '@/stores/auth';
import AppointmentDialog from '@/components/AppointmentDialog.vue';
import { apptStatus, fmtTime, todayStr } from '@/utils/dates';

const $q = useQuasar();
const auth = useAuth();
const weekStart = ref(startOfWeek(new Date()));
const items = ref([]);
const users = ref([]);
const userId = ref(null);
const dialog = ref(false);
const current = ref(null);

function startOfWeek(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); // segunda-feira
  return x;
}
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const filterOptions = computed(() => users.value.map((u) => ({ value: u.id, label: u.name })));
const days = computed(() =>
  Array.from({ length: 7 }, (_, i) => {
    const date = addDays(weekStart.value, i);
    const key = todayStr(date);
    return {
      key,
      date,
      num: date.getDate(),
      weekday: date.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', ''),
      isToday: key === todayStr(),
      items: items.value.filter((a) => todayStr(new Date(a.startAt)) === key),
    };
  }),
);
const rangeLabel = computed(() => {
  const end = addDays(weekStart.value, 6);
  const f = (d) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
  return `${f(weekStart.value)} – ${f(end)} de ${end.getFullYear()}`;
});

async function load() {
  try {
    items.value = (await api.get('/appointments', { params: { from: weekStart.value.toISOString(), to: addDays(weekStart.value, 7).toISOString(), userId: userId.value || undefined } })).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  }
}
function shift(n) {
  weekStart.value = addDays(weekStart.value, n);
  load();
}
function goToday() {
  weekStart.value = startOfWeek(new Date());
  load();
}
function openNew(date) {
  const start = new Date(date);
  if (todayStr(start) === todayStr() && start.getHours() >= 8) start.setHours(start.getHours() + 1, 0, 0, 0);
  else start.setHours(9, 0, 0, 0);
  current.value = { startAt: start, userId: userId.value };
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
    $q.notify({ type: 'negative', message: errorMessage(e) });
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
.week { display: grid; grid-template-columns: repeat(7, minmax(140px, 1fr)); gap: 10px; overflow-x: auto; }
.day { background: #f6f4fc; border-radius: 14px; padding: 8px; min-height: 260px; }
.day.today { background: #ece6ff; box-shadow: inset 0 0 0 2px #6d4df2; }
.day-num { line-height: 1.1; }
.appt { background: #fff; border-radius: 10px; padding: 6px 8px; margin-top: 8px; border-left: 4px solid #9e9e9e; transition: box-shadow 0.15s; }
.appt:hover, .appt:focus-visible { box-shadow: 0 2px 10px rgba(80, 60, 160, 0.16); outline: none; }
.st-CONFIRMED { border-left-color: #6d4df2; }
.st-CHECKED_IN { border-left-color: #009688; }
.st-DONE { border-left-color: #21ba45; }
.st-NO_SHOW { border-left-color: #f2c037; }
.st-CANCELED { border-left-color: #c10015; opacity: 0.6; text-decoration: line-through; }
</style>
