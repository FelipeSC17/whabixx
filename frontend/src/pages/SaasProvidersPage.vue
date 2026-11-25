<template>
  <q-page padding>
    <div class="q-mb-md">
      <h2 class="wb-page-title">Motores de WhatsApp</h2>
      <div class="wb-muted">Servidores que fazem a ponte com o WhatsApp. Cada conexão escolhe um deles.</div>
    </div>

    <div class="row q-col-gutter-md">
      <div v-for="p in list" :key="p.key" class="col-12 col-md-6">
        <q-card class="wb-card">
          <q-form @submit="save(p)">
            <q-card-section class="row items-center no-wrap">
              <div class="col">
                <div class="text-subtitle1 text-weight-bold">{{ p.label }}</div>
                <div class="text-caption wb-muted">{{ p.help }}</div>
              </div>
              <q-toggle v-model="p.enabled" :label="p.enabled ? 'Ligado' : 'Desligado'" color="positive" />
            </q-card-section>
            <q-card-section class="q-gutter-md">
              <q-input v-model="p.url" label="Endereço (URL)" outlined :placeholder="p.example"
                :rules="[(v) => /^https?:\/\//.test(v || '') || 'Comece com http:// ou https://']" />
              <q-input v-model="p.token" type="password" outlined autocomplete="off" :label="p.tokenLabel"
                :placeholder="p.hasToken ? 'Já configurado — preencha só para trocar' : ''"
                :rules="[(v) => p.hasToken || !!v || 'Informe a chave']" />
            </q-card-section>
            <q-card-actions align="right" class="q-px-md q-pb-md">
              <q-btn type="submit" color="primary" unelevated label="Salvar" :loading="saving === p.key" />
            </q-card-actions>
          </q-form>
        </q-card>
      </div>
    </div>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';

const $q = useQuasar();
const saving = ref(null);
const meta = {
  WUZAPI: { label: 'WuzAPI', help: 'Leve e rápido (licença MIT)', example: 'http://wuzapi:8080', tokenLabel: 'Token de administrador (WUZAPI_ADMIN_TOKEN)' },
  EVOLUTION: { label: 'Evolution API', help: 'Completo e popular (licença Apache-2.0)', example: 'http://evolution:8080', tokenLabel: 'Chave global (AUTHENTICATION_API_KEY)' },
};
const list = ref([]);

async function load() {
  try {
    const { data } = await api.get('/system/providers');
    list.value = Object.entries(meta).map(([key, m]) => ({ key, ...m, ...data[key], token: '' }));
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  }
}

async function save(p) {
  saving.value = p.key;
  try {
    const { data } = await api.put(`/system/providers/${p.key}`, { url: p.url, enabled: p.enabled, ...(p.token ? { token: p.token } : {}) });
    Object.assign(p, data, { token: '' });
    $q.notify({ type: 'positive', message: `${p.label} salvo` });
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    saving.value = null;
  }
}

onMounted(load);
</script>
