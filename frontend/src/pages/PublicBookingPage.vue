<template>
  <div class="booking-bg">
    <div class="booking-wrap">
      <q-card class="booking-card">
        <q-inner-loading :showing="loading" />

        <q-card-section v-if="notFound" class="text-center q-pa-xl">
          <q-icon name="event_busy" size="48px" color="grey-6" />
          <div class="text-h6 q-mt-md">Agendamento indisponível</div>
          <div class="wb-muted">Este link não existe ou não está aceitando agendamentos agora.</div>
        </q-card-section>

        <template v-else-if="info && done">
          <q-card-section class="text-center q-pa-xl">
            <q-icon name="event_available" size="56px" color="positive" />
            <div class="text-h5 q-mt-md">Horário marcado!</div>
            <div class="text-subtitle1 q-mt-sm">{{ info.title }}</div>
            <div class="text-h6 text-primary">{{ longSlot(done.startAt) }}</div>
            <div class="wb-muted q-mt-md">
              {{ done.confirmationSent ? 'Enviamos a confirmação para o seu WhatsApp.' : `Anote o horário. ${info.company} já recebeu seu agendamento.` }}
            </div>
          </q-card-section>
        </template>

        <template v-else-if="info">
          <q-card-section>
            <div class="text-caption text-uppercase text-primary text-weight-bold">{{ info.company }}</div>
            <h1 class="text-h5 q-my-xs">{{ info.title }}</h1>
            <div class="wb-muted"><q-icon name="schedule" /> {{ info.durationMin }} minutos</div>
            <div v-if="info.description" class="q-mt-sm desc">{{ info.description }}</div>
          </q-card-section>
          <q-separator />

          <q-card-section v-if="!info.days.length" class="text-center q-pa-lg wb-muted">Nenhum horário livre nos próximos dias. Tente mais tarde.</q-card-section>

          <q-card-section v-else-if="!slot">
            <div class="text-subtitle1 text-weight-medium q-mb-sm">1. Escolha o dia</div>
            <div class="days row no-wrap q-gutter-sm q-pb-sm">
              <button v-for="d in info.days" :key="d.date" type="button" class="day-chip" :class="{ active: d.date === dayKey }" @click="dayKey = d.date">
                <span class="text-caption text-uppercase">{{ weekday(d.date) }}</span>
                <span class="text-h6">{{ d.date.slice(8) }}</span>
                <span class="text-caption">{{ month(d.date) }}</span>
              </button>
            </div>
            <div class="text-subtitle1 text-weight-medium q-mt-md q-mb-sm">2. Escolha o horário</div>
            <div class="slots">
              <q-btn v-for="s in currentDay?.slots || []" :key="s" outline color="primary" no-caps :label="time(s)" @click="slot = s" />
            </div>
          </q-card-section>

          <q-card-section v-else>
            <q-btn flat dense no-caps icon="arrow_back" label="Trocar horário" class="q-mb-sm" @click="slot = null" />
            <div class="chosen q-mb-md">
              <q-icon name="event" size="22px" class="q-mr-sm" />
              <span class="text-weight-medium">{{ longSlot(slot) }}</span>
            </div>
            <q-form class="q-gutter-md" @submit.prevent="book">
              <q-input v-model="form.name" outlined label="Seu nome" autocomplete="name" :rules="[(v) => (v && v.trim().length >= 2) || 'Informe seu nome']" />
              <q-input v-model="form.phone" outlined label="WhatsApp com DDD" type="tel" autocomplete="tel" mask="(##) #####-####" unmasked-value hint="A confirmação chega por aqui" :rules="[(v) => (v && v.length >= 10) || 'Informe o WhatsApp com DDD']" />
              <q-input v-model="form.notes" outlined type="textarea" autogrow label="Observação (opcional)" />
              <q-banner v-if="error" dense class="bg-red-1 text-negative rounded-borders">{{ error }}</q-banner>
              <q-btn type="submit" color="primary" unelevated size="lg" class="full-width" label="Confirmar agendamento" :loading="sending" />
            </q-form>
          </q-card-section>
        </template>
      </q-card>
      <div class="text-center text-caption q-mt-md powered">Agendamento por <b>Whabixx</b></div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { api, errorMessage } from '@/api';

const route = useRoute();
const info = ref(null);
const loading = ref(true);
const notFound = ref(false);
const dayKey = ref(null);
const slot = ref(null);
const sending = ref(false);
const error = ref('');
const done = ref(null);
const form = ref({ name: '', phone: '', notes: '' });

const tz = computed(() => info.value?.timezone || 'America/Sao_Paulo');
const currentDay = computed(() => info.value?.days.find((d) => d.date === dayKey.value));
const atNoon = (date) => new Date(`${date}T12:00:00Z`);
const weekday = (date) => atNoon(date).toLocaleDateString('pt-BR', { weekday: 'short', timeZone: 'UTC' }).replace('.', '');
const month = (date) => atNoon(date).toLocaleDateString('pt-BR', { month: 'short', timeZone: 'UTC' }).replace('.', '');
const time = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: tz.value });
const longSlot = (iso) => new Date(iso).toLocaleString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: tz.value });

async function load() {
  loading.value = true;
  try {
    info.value = (await api.get(`/public/booking/${encodeURIComponent(route.params.slug)}`)).data;
    dayKey.value = info.value.days[0]?.date ?? null;
    document.title = `${info.value.title} · ${info.value.company}`;
  } catch {
    notFound.value = true;
  } finally {
    loading.value = false;
  }
}
async function book() {
  sending.value = true;
  error.value = '';
  try {
    done.value = (await api.post(`/public/booking/${encodeURIComponent(route.params.slug)}`, { name: form.value.name, phone: form.value.phone, startAt: slot.value, notes: form.value.notes || undefined })).data;
  } catch (e) {
    error.value = errorMessage(e);
    if (e.response?.data?.code === 'SLOT_TAKEN') {
      slot.value = null;
      await load();
    }
  } finally {
    sending.value = false;
  }
}
const originalTitle = document.title;
onMounted(load);
onBeforeUnmount(() => (document.title = originalTitle));
</script>

<style scoped>
.booking-bg { min-height: 100vh; background: linear-gradient(160deg, #efe9ff 0%, #f8f6fd 55%, #ffffff 100%); padding: 32px 16px; }
.booking-wrap { max-width: 560px; margin: 0 auto; }
.booking-card { border-radius: 20px; box-shadow: 0 10px 40px rgba(80, 60, 160, 0.12); min-height: 220px; }
.desc { white-space: pre-wrap; }
.days { overflow-x: auto; }
.day-chip { display: flex; flex-direction: column; align-items: center; min-width: 64px; padding: 8px 6px; border-radius: 14px; border: 1px solid #ddd6f7; background: #fff; cursor: pointer; font: inherit; color: inherit; line-height: 1.2; transition: background 0.15s, border-color 0.15s; }
.day-chip:hover, .day-chip:focus-visible { border-color: #6d4df2; outline: none; }
.day-chip.active { background: #6d4df2; border-color: #6d4df2; color: #fff; }
.slots { display: grid; grid-template-columns: repeat(auto-fill, minmax(88px, 1fr)); gap: 8px; }
.chosen { background: #f1ecff; border-radius: 12px; padding: 10px 14px; display: flex; align-items: center; text-transform: capitalize; }
.powered { color: #8a84a3; }
</style>
