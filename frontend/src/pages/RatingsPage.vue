<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Avaliações</h2>
        <div class="wb-muted">Notas de 1 a 5 que os clientes dão depois do atendimento</div>
      </div>
      <q-btn-toggle v-model="days" no-caps unelevated toggle-color="primary" color="white" text-color="dark"
        :options="[{ label: '7 dias', value: 7 }, { label: '30 dias', value: 30 }, { label: '90 dias', value: 90 }]" @update:model-value="load" />
    </div>

    <q-card v-if="auth.can('ADMIN')" class="wb-card q-mb-md">
      <q-card-section class="row items-center no-wrap">
        <div class="col">
          <div class="text-weight-bold">Pedir avaliação ao encerrar</div>
          <div class="text-caption wb-muted">O cliente recebe a pergunta e responde com um número de 1 a 5 (vale por 24 horas)</div>
        </div>
        <q-toggle v-model="settings.ratingEnabled" color="primary" @update:model-value="saveSettings" />
      </q-card-section>
      <q-slide-transition>
        <q-card-section v-show="settings.ratingEnabled" class="q-pt-none q-gutter-md">
          <q-input v-model="settings.ratingMessage" type="textarea" autogrow outlined label="Pergunta enviada ao cliente" @blur="saveSettings" />
          <q-input v-model="settings.ratingThanks" outlined label="Agradecimento após a nota" @blur="saveSettings" />
        </q-card-section>
      </q-slide-transition>
    </q-card>

    <div class="row q-col-gutter-md q-mb-md">
      <div class="col-12 col-sm-6 col-md-3">
        <q-card class="wb-card"><q-card-section>
          <div class="text-caption wb-muted">Média</div>
          <div class="text-h4 text-weight-bold">{{ data.average ?? '—' }}<span v-if="data.average" class="text-subtitle1 wb-muted"> / 5</span></div>
          <q-rating v-if="data.average" :model-value="data.average" readonly size="20px" color="amber-7" icon-half="star_half" />
        </q-card-section></q-card>
      </div>
      <div class="col-12 col-sm-6 col-md-3">
        <q-card class="wb-card"><q-card-section>
          <div class="text-caption wb-muted">Avaliações</div>
          <div class="text-h4 text-weight-bold">{{ data.total ?? 0 }}</div>
        </q-card-section></q-card>
      </div>
    </div>

    <div class="row q-col-gutter-md">
      <div class="col-12 col-md-5">
        <q-card class="wb-card">
          <q-card-section class="text-subtitle1 text-weight-bold">Por atendente</q-card-section>
          <q-list separator>
            <q-item v-if="!data.byUser?.length"><q-item-section class="wb-muted">Sem avaliações no período.</q-item-section></q-item>
            <q-item v-for="u in data.byUser" :key="u.userId ?? 0">
              <q-item-section>
                <q-item-label>{{ u.name }}</q-item-label>
                <q-item-label caption>{{ u.count }} avaliação(ões)</q-item-label>
              </q-item-section>
              <q-item-section side><div class="text-weight-bold">{{ u.average }} ★</div></q-item-section>
            </q-item>
          </q-list>
        </q-card>
      </div>
      <div class="col-12 col-md-7">
        <q-card class="wb-card">
          <q-card-section class="text-subtitle1 text-weight-bold">Últimas avaliações</q-card-section>
          <q-list separator>
            <q-item v-if="!data.recent?.length"><q-item-section class="wb-muted">Nada por aqui ainda.</q-item-section></q-item>
            <q-item v-for="r in data.recent" :key="r.id" clickable :to="{ path: '/atendimento', query: { tab: 'CLOSED', t: r.ticket.id } }">
              <q-item-section>
                <q-item-label>{{ r.ticket.contact.name }}</q-item-label>
                <q-item-label caption>{{ r.ticket.user?.name || 'Sem atendente' }} · {{ new Date(r.createdAt).toLocaleString('pt-BR') }}</q-item-label>
              </q-item-section>
              <q-item-section side><q-rating :model-value="r.score" readonly size="16px" color="amber-7" /></q-item-section>
            </q-item>
          </q-list>
        </q-card>
      </div>
    </div>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { useAuth } from '@/stores/auth';

const $q = useQuasar();
const auth = useAuth();
const days = ref(30);
const data = ref({});
const settings = ref({ ratingEnabled: false, ratingMessage: '', ratingThanks: '' });
const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });

async function load() {
  try {
    data.value = (await api.get('/ratings/summary', { params: { days: days.value } })).data;
  } catch (e) {
    fail(e);
  }
}
async function saveSettings() {
  try {
    const { ratingEnabled, ratingMessage, ratingThanks } = settings.value;
    settings.value = (await api.put('/tenant-settings', { ratingEnabled, ratingMessage, ratingThanks })).data;
  } catch (e) {
    fail(e);
  }
}
onMounted(async () => {
  load();
  try {
    settings.value = (await api.get('/tenant-settings')).data;
  } catch (e) {
    fail(e);
  }
});
</script>
