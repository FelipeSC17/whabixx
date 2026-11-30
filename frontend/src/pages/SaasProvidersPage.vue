<template>
  <q-page padding>
    <div class="q-mb-md">
      <h2 class="wb-page-title">{{ section === 'ai' ? 'Inteligência Artificial' : 'Motores de WhatsApp' }}</h2>
      <div class="wb-muted">{{ section === 'ai' ? 'Chave de IA usada nas sugestões de resposta de todas as empresas' : 'Servidores que fazem a ponte com o WhatsApp. Cada conexão escolhe um deles.' }}</div>
    </div>

    <div v-if="section !== 'ai'" class="row q-col-gutter-md">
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

    <q-card v-if="section !== 'engines'" class="wb-card" :class="{ 'q-mt-lg': section !== 'ai' }" style="max-width: 720px">
      <q-card-section class="row items-center no-wrap">
        <q-icon name="auto_awesome" size="28px" color="primary" />
        <div class="col q-ml-md">
          <div class="text-subtitle1 text-weight-bold">Inteligência artificial (Claude, da Anthropic)</div>
          <div class="text-caption wb-muted">
            Usada na sugestão de respostas. Crie a chave em console.anthropic.com → API Keys. Cada empresa liga a função na Base de conhecimento.
          </div>
        </div>
        <q-badge :color="ai.configured ? 'positive' : 'grey-6'" :label="ai.configured ? 'Configurada' : 'Não configurada'" />
      </q-card-section>
      <q-card-section class="row q-col-gutter-sm items-center">
        <q-input v-model="ai.key" class="col" type="password" outlined dense autocomplete="off" label="Chave da API (sk-ant-…)"
          :placeholder="ai.configured ? 'Já configurada — preencha só para trocar' : ''" />
        <div class="col-auto row q-gutter-sm">
          <q-btn color="primary" unelevated label="Salvar" :disable="!ai.key" :loading="saving === 'ai'" @click="saveAi(ai.key)" />
          <q-btn v-if="ai.configured" flat color="negative" label="Remover" @click="saveAi(null)" />
        </div>
      </q-card-section>
    </q-card>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';

/** engines = só motores; ai = só a chave de IA; all = tudo. */
const props = defineProps({ section: { type: String, default: 'all' } });
const section = props.section;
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

const ai = ref({ configured: false, key: '' });
async function saveAi(apiKey) {
  saving.value = 'ai';
  try {
    ai.value = { ...(await api.put('/system/ai', { apiKey })).data, key: '' };
    $q.notify({ type: 'positive', message: apiKey ? 'Chave da IA salva' : 'Chave da IA removida' });
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    saving.value = null;
  }
}

onMounted(async () => {
  load();
  try {
    ai.value = { ...(await api.get('/system/ai')).data, key: '' };
  } catch {
    /* tela segue funcionando para os motores */
  }
});
</script>
