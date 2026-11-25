<template>
  <q-page padding>
    <div class="q-mb-md">
      <h2 class="wb-page-title">Distribuição automática</h2>
      <div class="wb-muted">Entrega as conversas que chegam direto para um atendente, sem ninguém precisar clicar em "Atender"</div>
    </div>

    <q-card class="wb-card" style="max-width: 720px">
      <q-card-section>
        <q-option-group v-model="mode" :options="options" color="primary" @update:model-value="save" />
      </q-card-section>
      <q-separator />
      <q-card-section class="text-body2 wb-muted">
        <div class="q-mb-xs"><strong>Quem recebe:</strong> atendentes ativos da fila da conversa que estão com o Whabixx aberto agora. Se a conversa não tem fila, vale qualquer atendente.</div>
        <div class="q-mb-xs"><strong>Com chatbot:</strong> a entrega acontece quando o chatbot transfere para a fila.</div>
        <div><strong>Ninguém online:</strong> a conversa espera em "Aguardando".</div>
      </q-card-section>
    </q-card>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';

const $q = useQuasar();
const mode = ref('off');
const options = [
  { value: 'off', label: 'Desligada — atendentes escolhem em "Aguardando"' },
  { value: 'least_busy', label: 'Para quem está com menos conversas (recomendado)' },
  { value: 'round_robin', label: 'Rodízio — um de cada vez, em ordem' },
];

async function save(v) {
  try {
    await api.put('/tenant-settings', { autoAssign: v });
    $q.notify({ type: 'positive', message: 'Distribuição salva' });
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  }
}

onMounted(async () => {
  try {
    mode.value = (await api.get('/tenant-settings')).data.autoAssign;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  }
});
</script>
