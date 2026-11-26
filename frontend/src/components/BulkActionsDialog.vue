<template>
  <q-dialog :model-value="modelValue" persistent @update:model-value="(v) => emit('update:modelValue', v)">
    <q-card class="wb-card" style="width: 560px; max-width: 95vw">
      <q-card-section class="row items-center">
        <div class="text-h6 col">Ações em massa</div>
        <q-btn flat round dense icon="close" aria-label="Fechar" @click="emit('update:modelValue', false)" />
      </q-card-section>
      <q-card-section class="q-pt-none q-gutter-md">
        <div class="text-subtitle2">1. Quais atendimentos</div>
        <div class="row q-col-gutter-sm">
          <q-select v-model="f.status" :options="statusOptions" emit-value map-options outlined dense label="Situação" class="col-12 col-sm-6" @update:model-value="preview" />
          <q-select v-model="f.queueId" :options="queueOptions" emit-value map-options outlined dense label="Fila" class="col-12 col-sm-6" @update:model-value="preview" />
          <q-select v-model="f.connectionId" :options="connOptions" emit-value map-options outlined dense label="Canal" class="col-12 col-sm-6" @update:model-value="preview" />
          <q-input v-model.number="f.idleHours" type="number" min="0" outlined dense label="Parados há mais de (horas)" class="col-12 col-sm-6" debounce="400" @update:model-value="preview" />
        </div>
        <q-banner dense rounded :class="count ? 'bg-indigo-1 text-indigo-10' : 'bg-grey-2 text-grey-8'">
          <template #avatar><q-icon name="filter_alt" /></template>
          <span v-if="count === null">Calculando…</span>
          <span v-else><b>{{ count }}</b> {{ count === 1 ? 'atendimento será afetado' : 'atendimentos serão afetados' }}{{ count > 2000 ? ' (no máximo 2.000 por vez)' : '' }}.</span>
        </q-banner>

        <div class="text-subtitle2">2. O que fazer</div>
        <q-option-group v-model="action" :options="actions" type="radio" />
        <q-select v-if="action === 'transfer_queue'" v-model="targetQueue" :options="queueOptions.filter((q) => q.value !== undefined)" emit-value map-options outlined dense label="Mandar para a fila" />
        <q-select v-if="action === 'assign_user'" v-model="targetUser" :options="userOptions" emit-value map-options outlined dense label="Entregar para" />
        <q-input v-if="action === 'close'" v-model="reason" outlined dense label="Motivo do encerramento" />
        <div v-if="action === 'close'" class="text-caption wb-muted">Encerrar em massa não envia mensagem aos clientes.</div>
        <q-banner v-if="error" dense class="bg-red-1 text-negative rounded-borders">{{ error }}</q-banner>
      </q-card-section>
      <q-card-actions align="right">
        <q-btn flat label="Cancelar" @click="emit('update:modelValue', false)" />
        <q-btn unelevated color="primary" label="Aplicar" :disable="!count || !ready" :loading="running" @click="confirm" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';

const props = defineProps({ modelValue: Boolean });
const emit = defineEmits(['update:modelValue', 'done']);
const $q = useQuasar();
const f = ref({ status: 'PENDING', queueId: undefined, connectionId: undefined, idleHours: 0 });
const count = ref(null);
const action = ref('close');
const targetQueue = ref(null);
const targetUser = ref(null);
const reason = ref('Encerrado em massa');
const running = ref(false);
const error = ref('');
const queueOptions = ref([]);
const connOptions = ref([]);
const userOptions = ref([]);
const statusOptions = [
  { value: 'PENDING', label: 'Aguardando' },
  { value: 'OPEN', label: 'Em atendimento' },
  { value: 'BOTH', label: 'Aguardando e em atendimento' },
];
const actions = [
  { value: 'close', label: 'Encerrar' },
  { value: 'transfer_queue', label: 'Transferir para uma fila' },
  { value: 'assign_user', label: 'Entregar para um atendente' },
  { value: 'mark_read', label: 'Marcar como lidos' },
];
const ready = computed(() => (action.value === 'transfer_queue' ? targetQueue.value !== null : action.value === 'assign_user' ? !!targetUser.value : true));
const filterBody = () => {
  const x = f.value;
  return { status: x.status, idleHours: Number(x.idleHours) || 0, ...(x.queueId !== undefined ? { queueId: x.queueId } : {}), ...(x.connectionId ? { connectionId: x.connectionId } : {}) };
};

async function preview() {
  count.value = null;
  error.value = '';
  try {
    count.value = (await api.post('/tickets/bulk', { filter: filterBody() })).data.count;
  } catch (e) {
    error.value = errorMessage(e);
  }
}
function confirm() {
  const label = actions.find((a) => a.value === action.value).label.toLowerCase();
  $q.dialog({ title: 'Confirmar ação em massa', message: `${label[0].toUpperCase()}${label.slice(1)} ${count.value} atendimento(s)? Não dá para desfazer automaticamente.`, cancel: true }).onOk(async () => {
    running.value = true;
    try {
      const { data } = await api.post('/tickets/bulk', {
        filter: filterBody(), action: action.value,
        ...(action.value === 'transfer_queue' ? { queueId: targetQueue.value } : {}),
        ...(action.value === 'assign_user' ? { userId: targetUser.value } : {}),
        ...(action.value === 'close' ? { reason: reason.value } : {}),
      });
      $q.notify({ type: 'positive', message: `${data.count} atendimento(s) atualizados` });
      emit('done');
      emit('update:modelValue', false);
    } catch (e) {
      error.value = errorMessage(e);
    } finally {
      running.value = false;
    }
  });
}
watch(
  () => props.modelValue,
  async (open) => {
    if (!open) return;
    error.value = '';
    const [q, c, u] = await Promise.allSettled([api.get('/queues'), api.get('/connections'), api.get('/users/directory')]);
    queueOptions.value = [{ value: undefined, label: 'Todas' }, { value: null, label: 'Sem fila' }, ...(q.value?.data ?? []).map((x) => ({ value: x.id, label: x.name }))];
    connOptions.value = [{ value: undefined, label: 'Todos' }, ...(c.value?.data ?? []).map((x) => ({ value: x.id, label: x.name }))];
    userOptions.value = (u.value?.data ?? []).map((x) => ({ value: x.id, label: x.name }));
    preview();
  },
);
</script>
