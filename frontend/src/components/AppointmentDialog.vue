<template>
  <q-dialog :model-value="modelValue" persistent @update:model-value="(v) => emit('update:modelValue', v)">
    <q-card class="wb-card" style="width: 560px; max-width: 95vw">
      <q-card-section class="row items-center">
        <div class="text-h6 col">{{ form.id ? 'Agendamento' : 'Novo agendamento' }}</div>
        <q-badge v-if="form.source === 'link'" outline color="primary" label="Agendado pelo link" class="q-mr-sm" />
        <q-btn v-if="form.id" flat round dense icon="delete" color="negative" aria-label="Excluir" @click="remove" />
      </q-card-section>
      <q-card-section class="q-gutter-md q-pt-none">
        <q-input v-model="form.title" outlined label="O que é (ex.: Consulta, Retirada de encomenda)" autofocus />
        <div class="row q-col-gutter-md">
          <q-input v-model="form.startAt" type="datetime-local" outlined stack-label label="Início" class="col-7" />
          <q-select v-model="form.durationMin" :options="durations" emit-value map-options outlined label="Duração" class="col-5" />
        </div>
        <ContactSelect v-model="form.contactId" :initial="form.contact" />
        <q-select v-model="form.userId" :options="userOptions" emit-value map-options clearable outlined label="Profissional / responsável" />
        <q-select v-model="form.reminderHours" :options="reminders" emit-value map-options outlined label="Lembrete pelo WhatsApp" hint="Enviado ao contato pelo número conectado" />
        <q-input v-model="form.notes" type="textarea" autogrow outlined label="Observações" />
        <div v-if="form.id">
          <div class="text-caption wb-muted q-mb-xs">Situação</div>
          <div class="row q-gutter-xs">
            <q-btn
              v-for="(s, key) in apptStatus"
              :key="key"
              :outline="form.status !== key"
              unelevated
              dense
              no-caps
              size="sm"
              :color="s.color"
              :icon="s.icon"
              :label="s.label"
              @click="setStatus(key)"
            />
          </div>
        </div>
        <q-banner v-if="error" dense class="bg-red-1 text-negative rounded-borders">{{ error }}</q-banner>
      </q-card-section>
      <q-card-actions align="right">
        <q-btn flat label="Fechar" @click="emit('update:modelValue', false)" />
        <q-btn color="primary" unelevated label="Salvar" :loading="saving" :disable="!form.title || !form.startAt" @click="save" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import ContactSelect from '@/components/ContactSelect.vue';
import { apptStatus, fromLocalInput, toLocalInput } from '@/utils/dates';

const props = defineProps({
  modelValue: Boolean,
  /** Agendamento existente, ou { startAt } para um novo. */
  appointment: { type: Object, default: null },
  users: { type: Array, default: () => [] },
});
const emit = defineEmits(['update:modelValue', 'saved']);
const $q = useQuasar();
const form = ref({});
const saving = ref(false);
const error = ref('');
const userOptions = computed(() => props.users.map((u) => ({ value: u.id, label: u.name })));
const durations = [15, 20, 30, 45, 60, 90, 120, 180, 240].map((m) => ({ value: m, label: m < 60 ? `${m} min` : `${m / 60} h`.replace('.5', ',5') }));
const reminders = [
  { value: 0, label: 'Sem lembrete' },
  { value: 2, label: '2 horas antes' },
  { value: 24, label: '1 dia antes' },
  { value: 48, label: '2 dias antes' },
];

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return;
    error.value = '';
    const a = props.appointment ?? {};
    const dur = a.endAt && a.startAt ? Math.round((new Date(a.endAt) - new Date(a.startAt)) / 60000) : 30;
    form.value = {
      id: a.id,
      title: a.title ?? '',
      startAt: toLocalInput(a.startAt),
      durationMin: dur,
      contactId: a.contactId ?? null,
      contact: a.contact ?? null,
      userId: a.userId ?? null,
      notes: a.notes ?? '',
      reminderHours: a.reminderHours ?? 24,
      status: a.status,
      source: a.source,
    };
    if (!durations.some((d) => d.value === dur)) durations.push({ value: dur, label: `${dur} min` });
  },
);

async function save() {
  saving.value = true;
  error.value = '';
  const f = form.value;
  const body = { title: f.title, startAt: fromLocalInput(f.startAt), durationMin: f.durationMin, contactId: f.contactId ?? null, userId: f.userId ?? null, notes: f.notes || null, reminderHours: f.reminderHours };
  try {
    if (f.id) await api.put(`/appointments/${f.id}`, body);
    else await api.post('/appointments', body);
    emit('saved');
    emit('update:modelValue', false);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
async function setStatus(status) {
  try {
    await api.post(`/appointments/${form.value.id}/status`, { status });
    form.value.status = status;
    emit('saved');
  } catch (e) {
    error.value = errorMessage(e);
  }
}
function remove() {
  $q.dialog({ title: 'Excluir agendamento', message: 'Excluir de vez? Para manter o histórico, prefira marcar como Cancelado.', cancel: true }).onOk(async () => {
    try {
      await api.delete(`/appointments/${form.value.id}`);
      emit('saved');
      emit('update:modelValue', false);
    } catch (e) {
      error.value = errorMessage(e);
    }
  });
}
</script>
