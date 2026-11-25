<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Conexões</h2>
        <div class="wb-muted">Números de WhatsApp ligados ao Whabixx</div>
      </div>
      <q-btn v-if="isAdmin" color="primary" unelevated icon="add" label="Nova conexão" @click="openCreate" />
    </div>

    <q-banner v-if="!loading && isAdmin && !available.length" class="bg-orange-1 text-orange-10 rounded-borders q-mb-md">
      Nenhum motor de WhatsApp está disponível. O administrador da plataforma precisa configurar em
      <strong>Painel SaaS → Motores de WhatsApp</strong>.
    </q-banner>

    <div v-if="!loading && !rows.length" class="text-center q-pa-xl wb-muted">
      <q-icon name="smartphone" size="48px" color="grey-5" />
      <div class="q-mt-sm">Nenhuma conexão ainda.</div>
    </div>

    <div class="row q-col-gutter-md">
      <div v-for="c in rows" :key="c.id" class="col-12 col-sm-6 col-lg-4">
        <q-card class="wb-card">
          <q-card-section class="row items-start no-wrap">
            <q-avatar :color="statusInfo[c.status].color" text-color="white" icon="smartphone" />
            <div class="q-ml-md col">
              <div class="text-subtitle1 text-weight-bold ellipsis">
                {{ c.name }}
                <q-icon v-if="c.isDefault" name="star" color="amber-7" size="18px"><q-tooltip>Conexão padrão</q-tooltip></q-icon>
              </div>
              <div class="text-caption wb-muted">{{ providerLabel[c.provider] }}</div>
              <q-chip dense :color="statusInfo[c.status].bg" :text-color="statusInfo[c.status].color" class="q-ml-none">
                {{ statusInfo[c.status].label }}
              </q-chip>
              <div v-if="c.phone" class="text-caption">+{{ c.phone }}</div>
              <q-select v-if="isAdmin" :model-value="c.chatFlowId" :options="flowOptions" emit-value map-options dense borderless
                options-dense class="q-mt-xs" style="max-width: 240px" @update:model-value="(v) => setFlow(c, v)">
                <template #prepend><q-icon name="smart_toy" size="18px" :color="c.chatFlowId ? 'primary' : 'grey-5'" /></template>
              </q-select>
            </div>
            <q-btn v-if="isAdmin" flat round dense icon="more_vert" aria-label="Mais opções">
              <q-menu>
                <q-list dense style="min-width: 190px">
                  <q-item v-close-popup clickable @click="rename(c)"><q-item-section>Renomear</q-item-section></q-item>
                  <q-item v-if="!c.isDefault" v-close-popup clickable @click="makeDefault(c)"><q-item-section>Tornar padrão</q-item-section></q-item>
                  <q-item v-if="c.status === 'CONNECTED'" v-close-popup clickable @click="openSend(c)"><q-item-section>Enviar mensagem de teste</q-item-section></q-item>
                  <q-separator />
                  <q-item v-close-popup clickable class="text-negative" @click="remove(c)"><q-item-section>Excluir conexão</q-item-section></q-item>
                </q-list>
              </q-menu>
            </q-btn>
          </q-card-section>
          <q-card-actions v-if="isAdmin" class="q-px-md q-pb-md">
            <q-btn v-if="c.status !== 'CONNECTED'" color="primary" unelevated icon="qr_code_2" label="Conectar"
              :loading="busy === c.id" @click="connect(c)" />
            <q-btn v-else outline color="negative" icon="link_off" label="Desconectar" :loading="busy === c.id" @click="logout(c)" />
            <q-space />
            <q-btn flat round dense icon="refresh" aria-label="Atualizar status" :loading="busy === `r${c.id}`" @click="refresh(c)" />
          </q-card-actions>
        </q-card>
      </div>
    </div>

    <!-- Nova conexão -->
    <q-dialog v-model="createDialog" persistent>
      <q-card class="wb-card" style="width: 420px; max-width: 95vw">
        <q-card-section class="text-h6">Nova conexão</q-card-section>
        <q-form @submit="create">
          <q-card-section class="q-gutter-md">
            <q-input v-model="form.name" label="Nome (ex.: Vendas)" outlined autofocus :rules="[(v) => !!v?.trim() || 'Informe um nome']" />
            <div class="text-caption wb-muted">Motor de WhatsApp</div>
            <q-option-group v-model="form.provider" :options="providerOptions" color="primary" />
          </q-card-section>
          <q-card-actions align="right">
            <q-btn flat label="Cancelar" v-close-popup />
            <q-btn type="submit" color="primary" unelevated label="Criar" :loading="saving" :disable="!form.provider" />
          </q-card-actions>
        </q-form>
      </q-card>
    </q-dialog>

    <!-- QR Code -->
    <q-dialog v-model="qrDialog" @hide="stopPolling">
      <q-card class="wb-card text-center" style="width: 380px; max-width: 95vw">
        <q-card-section class="text-h6">Conectar "{{ current?.name }}"</q-card-section>
        <q-card-section>
          <img v-if="current?.qrCode" :src="current.qrCode" alt="QR Code para conectar o WhatsApp" style="width: 260px; height: 260px" />
          <div v-else class="q-pa-lg"><q-spinner size="40px" color="primary" /><div class="q-mt-sm wb-muted">Gerando QR Code…</div></div>
          <ol class="text-left text-body2 q-mt-md q-pl-md">
            <li>Abra o WhatsApp no celular</li>
            <li>Toque em <strong>Configurações → Aparelhos conectados</strong></li>
            <li>Toque em <strong>Conectar um aparelho</strong> e aponte para o código</li>
          </ol>
        </q-card-section>
        <q-card-actions align="center">
          <q-btn flat label="Gerar novo código" icon="refresh" :loading="busy === current?.id" @click="connect(current, true)" />
          <q-btn flat label="Fechar" v-close-popup />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <!-- Envio de teste -->
    <q-dialog v-model="sendDialog">
      <q-card class="wb-card" style="width: 420px; max-width: 95vw">
        <q-card-section class="text-h6">Mensagem de teste</q-card-section>
        <q-form @submit="sendTest">
          <q-card-section class="q-gutter-md">
            <q-input v-model="send.to" label="Número com DDI e DDD" hint="Ex.: 5511999990000" outlined
              :rules="[(v) => /^\d{10,15}$/.test(v || '') || 'Só números, com DDI e DDD']" />
            <q-input v-model="send.text" type="textarea" autogrow label="Mensagem" outlined :rules="[(v) => !!v || 'Escreva a mensagem']" />
          </q-card-section>
          <q-card-actions align="right">
            <q-btn flat label="Cancelar" v-close-popup />
            <q-btn type="submit" color="primary" unelevated icon="send" label="Enviar" :loading="saving" />
          </q-card-actions>
        </q-form>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { useAuth } from '@/stores/auth';

const $q = useQuasar();
const auth = useAuth();
const isAdmin = computed(() => auth.can('ADMIN'));

const providerLabel = { WUZAPI: 'WuzAPI', EVOLUTION: 'Evolution API' };
const statusInfo = {
  CONNECTED: { label: 'Conectado', color: 'positive', bg: 'green-1' },
  QRCODE: { label: 'Aguardando leitura do QR', color: 'info', bg: 'blue-1' },
  CONNECTING: { label: 'Conectando…', color: 'warning', bg: 'orange-1' },
  DISCONNECTED: { label: 'Desconectado', color: 'grey-7', bg: 'grey-3' },
};

const rows = ref([]);
const available = ref([]);
const loading = ref(true);
const saving = ref(false);
const busy = ref(null);
const createDialog = ref(false);
const qrDialog = ref(false);
const sendDialog = ref(false);
const form = ref({ name: '', provider: null });
const send = ref({ to: '', text: 'Olá! Mensagem de teste do Whabixx.' });
const currentId = ref(null);
const current = computed(() => rows.value.find((r) => r.id === currentId.value));
const providerOptions = computed(() => available.value.map((p) => ({ value: p, label: providerLabel[p] })));

const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });
const replace = (c) => {
  const i = rows.value.findIndex((r) => r.id === c.id);
  if (i >= 0) rows.value[i] = c;
  else rows.value.push(c);
};

const flows = ref([]);
const flowOptions = computed(() => [{ value: null, label: 'Sem chatbot' }, ...flows.value.map((f) => ({ value: f.id, label: `Chatbot: ${f.name}` }))]);
async function setFlow(c, chatFlowId) {
  try {
    replace((await api.put(`/connections/${c.id}`, { chatFlowId })).data);
    $q.notify({ type: 'positive', message: chatFlowId ? 'Chatbot ligado à conexão' : 'Chatbot desligado desta conexão' });
  } catch (e) {
    fail(e);
  }
}

async function load() {
  try {
    const [c, a] = await Promise.all([api.get('/connections'), api.get('/system/providers/available')]);
    rows.value = c.data;
    available.value = a.data;
    if (isAdmin.value) flows.value = (await api.get('/chat-flows')).data;
  } catch (e) {
    fail(e);
  } finally {
    loading.value = false;
  }
}

function openCreate() {
  form.value = { name: '', provider: available.value[0] || null };
  createDialog.value = true;
}

async function create() {
  saving.value = true;
  try {
    const { data } = await api.post('/connections', form.value);
    replace(data);
    createDialog.value = false;
    $q.notify({ type: 'positive', message: 'Conexão criada. Clique em Conectar para ler o QR Code.' });
  } catch (e) {
    fail(e);
  } finally {
    saving.value = false;
  }
}

// Enquanto o QR está aberto, consulta a conexão para trocar o código e detectar a conexão.
let timer = null;
function startPolling() {
  stopPolling();
  timer = setInterval(async () => {
    try {
      const { data } = await api.post(`/connections/${currentId.value}/refresh`);
      replace(data);
      if (data.status === 'CONNECTED') {
        stopPolling();
        qrDialog.value = false;
        $q.notify({ type: 'positive', message: `"${data.name}" conectado!` });
      }
    } catch {
      /* tenta de novo no próximo ciclo */
    }
  }, 3000);
}
function stopPolling() {
  if (timer) clearInterval(timer);
  timer = null;
}

async function connect(c, again = false) {
  busy.value = c.id;
  currentId.value = c.id;
  if (!again) qrDialog.value = true;
  try {
    const { data } = await api.post(`/connections/${c.id}/connect`);
    replace(data);
    if (data.status === 'CONNECTED') {
      qrDialog.value = false;
      $q.notify({ type: 'positive', message: 'Já está conectado.' });
    } else startPolling();
  } catch (e) {
    qrDialog.value = false;
    fail(e);
  } finally {
    busy.value = null;
  }
}

async function refresh(c) {
  busy.value = `r${c.id}`;
  try {
    replace((await api.post(`/connections/${c.id}/refresh`)).data);
  } catch (e) {
    fail(e);
  } finally {
    busy.value = null;
  }
}

function logout(c) {
  $q.dialog({ title: 'Desconectar', message: `Desconectar o WhatsApp de "${c.name}"? Será preciso ler o QR Code de novo.`, cancel: true })
    .onOk(async () => {
      busy.value = c.id;
      try {
        replace((await api.post(`/connections/${c.id}/logout`)).data);
      } catch (e) {
        fail(e);
      } finally {
        busy.value = null;
      }
    });
}

function rename(c) {
  $q.dialog({ title: 'Renomear', prompt: { model: c.name, type: 'text' }, cancel: true }).onOk(async (name) => {
    try {
      replace((await api.put(`/connections/${c.id}`, { name })).data);
    } catch (e) {
      fail(e);
    }
  });
}

async function makeDefault(c) {
  try {
    await api.put(`/connections/${c.id}`, { isDefault: true });
    await load();
  } catch (e) {
    fail(e);
  }
}

function remove(c) {
  $q.dialog({
    title: 'Excluir conexão',
    message: `Excluir "${c.name}"? O WhatsApp será desconectado e a conexão apagada. Não dá para desfazer.`,
    cancel: true,
    persistent: true,
  }).onOk(async () => {
    try {
      await api.delete(`/connections/${c.id}`);
      rows.value = rows.value.filter((r) => r.id !== c.id);
      $q.notify({ type: 'positive', message: 'Conexão excluída' });
    } catch (e) {
      fail(e);
    }
  });
}

function openSend(c) {
  currentId.value = c.id;
  sendDialog.value = true;
}

async function sendTest() {
  saving.value = true;
  try {
    await api.post(`/connections/${currentId.value}/send-test`, send.value);
    sendDialog.value = false;
    $q.notify({ type: 'positive', message: 'Mensagem enviada' });
  } catch (e) {
    fail(e);
  } finally {
    saving.value = false;
  }
}

onMounted(load);
onBeforeUnmount(stopPolling);
</script>
