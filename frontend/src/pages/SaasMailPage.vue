<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">E-mail da plataforma (SMTP)</h2>
        <div class="wb-muted">Servidor usado para os e-mails do sistema, como “Esqueci minha senha”.</div>
      </div>
      <q-btn color="primary" unelevated icon="save" label="Salvar" :loading="saving" :disable="!cfg" @click="save" />
    </div>
    <q-card v-if="cfg" class="wb-card q-mb-md" style="max-width: 760px">
      <q-card-section class="q-gutter-md">
        <div class="row q-col-gutter-sm">
          <q-select v-model="preset" :options="presets" emit-value map-options outlined dense label="Provedor" class="col-12 col-sm-5" @update:model-value="applyPreset" />
          <q-input v-model="cfg.host" outlined dense label="Servidor SMTP" class="col-12 col-sm-4" />
          <q-input v-model.number="cfg.port" type="number" outlined dense label="Porta" class="col-6 col-sm-2" />
          <div class="col-6 col-sm-1 flex items-center"><q-checkbox v-model="cfg.secure" label="SSL" dense /></div>
        </div>
        <div class="row q-col-gutter-sm">
          <q-input v-model="cfg.user" outlined dense label="Usuário" autocomplete="off" class="col-12 col-sm-6" />
          <q-input v-model="password" type="password" outlined dense autocomplete="new-password" class="col-12 col-sm-6" :label="cfg.passwordSet ? 'Senha (já salva — preencha só para trocar)' : 'Senha'" />
        </div>
        <div class="row q-col-gutter-sm">
          <q-input v-model="cfg.fromName" outlined dense label="Nome do remetente" class="col-12 col-sm-6" />
          <q-input v-model="cfg.fromEmail" outlined dense type="email" label="E-mail do remetente" class="col-12 col-sm-6" />
        </div>
        <div class="text-caption wb-muted">No Gmail/Google Workspace use uma <b>senha de app</b> (Conta Google → Segurança → Senhas de app), não a senha normal.</div>
      </q-card-section>
    </q-card>
    <q-card v-if="cfg" class="wb-card" style="max-width: 760px">
      <q-card-section class="row items-center q-gutter-sm">
        <div class="col-12 text-subtitle2">Testar envio</div>
        <q-input v-model="testTo" outlined dense type="email" label="Enviar teste para" class="col" />
        <q-btn outline color="primary" icon="send" label="Enviar teste" :loading="testing" :disable="!testTo" @click="test" />
      </q-card-section>
    </q-card>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';

const $q = useQuasar();
const cfg = ref(null);
const password = ref('');
const saving = ref(false);
const testTo = ref('');
const testing = ref(false);
const preset = ref('custom');
const presets = [
  { value: 'gmail', label: 'Gmail / Google Workspace', host: 'smtp.gmail.com', port: 465, secure: true },
  { value: 'outlook', label: 'Outlook / Microsoft 365', host: 'smtp.office365.com', port: 587, secure: false },
  { value: 'hostinger', label: 'Hostinger', host: 'smtp.hostinger.com', port: 465, secure: true },
  { value: 'locaweb', label: 'Locaweb', host: 'email-ssl.com.br', port: 465, secure: true },
  { value: 'custom', label: 'Outro' },
];
function applyPreset(v) {
  const p = presets.find((x) => x.value === v);
  if (p?.host) Object.assign(cfg.value, { host: p.host, port: p.port, secure: p.secure });
}
async function load() {
  cfg.value = (await api.get('/saas/mail')).data;
}
async function save() {
  saving.value = true;
  try {
    const { host, port, secure, user, fromName, fromEmail } = cfg.value;
    await api.put('/saas/mail', { host, port: Number(port), secure, user, fromName, fromEmail, password: password.value || undefined });
    password.value = '';
    await load();
    $q.notify({ type: 'positive', message: 'E-mail da plataforma salvo' });
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    saving.value = false;
  }
}
async function test() {
  testing.value = true;
  try {
    await api.post('/saas/mail/test', { to: testTo.value });
    $q.notify({ type: 'positive', message: `E-mail de teste enviado para ${testTo.value}` });
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    testing.value = false;
  }
}
onMounted(() => load().catch((e) => $q.notify({ type: 'negative', message: errorMessage(e) })));
</script>
