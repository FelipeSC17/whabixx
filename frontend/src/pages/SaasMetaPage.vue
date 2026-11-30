<template>
  <q-page padding>
    <div class="q-mb-md">
      <h2 class="wb-page-title">Meta — WhatsApp Oficial, Instagram e Messenger</h2>
      <div class="wb-muted">Ligação da plataforma com o aplicativo da Meta. Cada empresa depois conecta o próprio número ou página em Canais.</div>
    </div>
    <template v-if="cfg">
      <q-card class="wb-card q-mb-md" style="max-width: 820px">
        <q-card-section>
          <div class="text-subtitle1 text-weight-medium q-mb-sm">1. No painel de desenvolvedores da Meta (developers.facebook.com)</div>
          <ol class="q-pl-md q-my-none text-body2">
            <li>Crie um aplicativo do tipo <b>Empresa</b> e adicione os produtos <b>WhatsApp</b>, <b>Messenger</b> e/ou <b>Instagram</b>.</li>
            <li>Em <b>Webhooks</b>, cadastre o endereço e o token abaixo e assine os campos <b>messages</b>.</li>
            <li>Em <b>Configurações do app → Básico</b>, copie a <b>Chave secreta do aplicativo</b> e cole no passo 2.</li>
          </ol>
          <div class="copy-row row items-center no-wrap q-mt-md">
            <div class="col ellipsis text-caption">Endereço (URL de retorno): {{ cfg.webhookUrl }}</div>
            <q-btn flat dense round size="sm" icon="content_copy" aria-label="Copiar endereço" @click="copy(cfg.webhookUrl)" />
          </div>
          <div class="copy-row row items-center no-wrap q-mt-xs">
            <div class="col ellipsis text-caption">Token de verificação: {{ cfg.verifyToken }}</div>
            <q-btn flat dense round size="sm" icon="content_copy" aria-label="Copiar token" @click="copy(cfg.verifyToken)" />
          </div>
          <q-banner v-if="!cfg.webhookUrl.startsWith('https://')" dense class="bg-orange-1 text-orange-10 rounded-borders q-mt-sm">
            A Meta só aceita endereço com HTTPS. Isso fica certo quando o sistema for publicado no servidor (Etapa 10).
          </q-banner>
        </q-card-section>
      </q-card>
      <q-card class="wb-card" style="max-width: 820px">
        <q-card-section>
          <div class="text-subtitle1 text-weight-medium">2. Chave secreta do aplicativo</div>
          <div class="text-caption wb-muted q-mb-sm">Com ela o Whabixx confere que cada aviso veio mesmo da Meta. Sem ela, os avisos são recusados.</div>
          <div class="row q-gutter-sm items-center">
            <q-input v-model="secret" outlined dense type="password" autocomplete="off" class="col" :label="cfg.appSecretSet ? 'Já salva — preencha só para trocar' : 'Chave secreta do aplicativo'" />
            <q-btn unelevated color="primary" label="Salvar" :disable="secret.trim().length < 16" :loading="saving" @click="save" />
          </div>
          <q-badge v-if="cfg.appSecretSet" color="positive" class="q-mt-sm" label="Chave configurada" />
        </q-card-section>
      </q-card>
    </template>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { copyToClipboard, useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';

const $q = useQuasar();
const cfg = ref(null);
const secret = ref('');
const saving = ref(false);
const load = async () => {
  cfg.value = (await api.get('/saas/meta')).data;
};
async function save() {
  saving.value = true;
  try {
    await api.put('/saas/meta', { appSecret: secret.value.trim() });
    secret.value = '';
    await load();
    $q.notify({ type: 'positive', message: 'Chave salva' });
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    saving.value = false;
  }
}
async function copy(v) {
  await copyToClipboard(v);
  $q.notify({ type: 'positive', message: 'Copiado' });
}
onMounted(() => load().catch((e) => $q.notify({ type: 'negative', message: errorMessage(e) })));
</script>

<style scoped>
.copy-row { background: #f4f1ff; border-radius: 8px; padding: 2px 4px 2px 10px; }
</style>
