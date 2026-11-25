<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Horário de atendimento</h2>
        <div class="wb-muted">Fora deste horário o cliente recebe um aviso e a conversa fica aguardando (o chatbot não inicia)</div>
      </div>
      <q-btn color="primary" unelevated icon="save" label="Salvar" :loading="saving" :disable="!bh" @click="save" />
    </div>

    <template v-if="bh">
      <q-card class="wb-card q-mb-md">
        <q-card-section class="row items-center no-wrap">
          <div class="col">
            <div class="text-weight-bold">Usar horário de atendimento</div>
            <div class="text-caption wb-muted">Desligado = atende 24 horas</div>
          </div>
          <q-toggle v-model="bh.enabled" color="primary" />
        </q-card-section>
        <q-card-section v-if="bh.enabled" class="q-pt-none">
          <q-select v-model="bh.timezone" :options="timezones" outlined dense label="Fuso horário" style="max-width: 320px" />
        </q-card-section>
      </q-card>

      <q-card v-if="bh.enabled" class="wb-card q-mb-md">
        <q-list separator>
          <q-item v-for="d in days" :key="d.key" class="q-py-md">
            <q-item-section style="max-width: 140px">
              <q-toggle :model-value="bh.week[d.key].length > 0" :label="d.label" @update:model-value="(on) => toggleDay(d.key, on)" />
            </q-item-section>
            <q-item-section>
              <div v-if="!bh.week[d.key].length" class="wb-muted">Fechado</div>
              <div v-for="(r, i) in bh.week[d.key]" :key="i" class="row items-center q-gutter-sm q-mb-xs">
                <q-input v-model="r[0]" type="time" dense outlined style="width: 130px" aria-label="Abre às" />
                <span>às</span>
                <q-input v-model="r[1]" type="time" dense outlined style="width: 130px" aria-label="Fecha às" />
                <q-btn flat round dense icon="remove_circle_outline" aria-label="Remover faixa" @click="bh.week[d.key].splice(i, 1)" />
              </div>
              <div v-if="bh.week[d.key].length" class="row q-gutter-sm">
                <q-btn flat dense no-caps size="sm" icon="add" color="primary" label="Outra faixa (ex.: depois do almoço)" @click="bh.week[d.key].push(['13:00', '18:00'])" />
                <q-btn flat dense no-caps size="sm" icon="content_copy" label="Copiar para todos os dias úteis" @click="copyToWeekdays(d.key)" />
              </div>
            </q-item-section>
          </q-item>
        </q-list>
      </q-card>

      <q-card v-if="bh.enabled" class="wb-card">
        <q-card-section>
          <q-input v-model="bh.message" type="textarea" autogrow outlined label="Mensagem enviada fora do horário" />
        </q-card-section>
      </q-card>
    </template>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';

const $q = useQuasar();
const bh = ref(null);
const saving = ref(false);
const days = [
  { key: 'mon', label: 'Segunda' },
  { key: 'tue', label: 'Terça' },
  { key: 'wed', label: 'Quarta' },
  { key: 'thu', label: 'Quinta' },
  { key: 'fri', label: 'Sexta' },
  { key: 'sat', label: 'Sábado' },
  { key: 'sun', label: 'Domingo' },
];
const timezones = ['America/Sao_Paulo', 'America/Manaus', 'America/Cuiaba', 'America/Belem', 'America/Fortaleza', 'America/Recife', 'America/Bahia', 'America/Rio_Branco', 'America/Noronha'];

function toggleDay(key, on) {
  bh.value.week[key] = on ? [['08:00', '18:00']] : [];
}
function copyToWeekdays(from) {
  for (const d of ['mon', 'tue', 'wed', 'thu', 'fri']) bh.value.week[d] = bh.value.week[from].map((r) => [...r]);
  $q.notify({ type: 'info', message: 'Copiado para segunda a sexta. Lembre de salvar.' });
}

async function save() {
  for (const d of days) {
    for (const [a, b] of bh.value.week[d.key]) {
      if (!a || !b || a >= b) {
        $q.notify({ type: 'negative', message: `${d.label}: o horário de abrir precisa ser antes do de fechar` });
        return;
      }
    }
  }
  saving.value = true;
  try {
    bh.value = (await api.put('/tenant-settings', { businessHours: bh.value })).data.businessHours;
    $q.notify({ type: 'positive', message: 'Horário salvo' });
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    saving.value = false;
  }
}

onMounted(async () => {
  try {
    bh.value = (await api.get('/tenant-settings')).data.businessHours;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  }
});
</script>
