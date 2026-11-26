<template>
  <q-page padding>
    <div class="q-mb-md">
      <h2 class="wb-page-title">Follow-up automático</h2>
      <div class="wb-muted">Quando a empresa respondeu e o cliente sumiu, o Whabixx manda um lembrete — uma vez por conversa</div>
    </div>
    <q-card v-if="fu" class="wb-card" style="max-width: 720px">
      <q-card-section class="row items-center no-wrap">
        <div class="col">
          <div class="text-weight-bold">Enviar follow-up</div>
          <div class="text-caption wb-muted">Vale para conversas em atendimento ou aguardando, sem chatbot ativo</div>
        </div>
        <q-toggle v-model="fu.enabled" color="primary" />
      </q-card-section>
      <q-card-section v-if="fu.enabled" class="q-gutter-md">
        <q-input v-model.number="fu.afterMinutes" type="number" min="5" outlined label="Depois de quantos minutos sem resposta"
          :hint="hint" style="max-width: 320px" />
        <q-input v-model="fu.message" type="textarea" autogrow outlined label="Mensagem do lembrete" />
      </q-card-section>
      <q-card-actions align="right" class="q-pa-md">
        <q-btn color="primary" unelevated label="Salvar" :loading="saving" @click="save" />
      </q-card-actions>
    </q-card>
  </q-page>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';

const $q = useQuasar();
const fu = ref(null);
const saving = ref(false);
const hint = computed(() => {
  const m = Number(fu.value?.afterMinutes) || 0;
  return m >= 60 ? `= ${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : 'Mínimo 5 minutos';
});
async function save() {
  saving.value = true;
  try {
    fu.value = (await api.put('/tenant-settings', { followUp: { ...fu.value, afterMinutes: Number(fu.value.afterMinutes) } })).data.followUp;
    $q.notify({ type: 'positive', message: 'Follow-up salvo' });
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    saving.value = false;
  }
}
onMounted(async () => {
  try {
    fu.value = (await api.get('/tenant-settings')).data.followUp;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  }
});
</script>
