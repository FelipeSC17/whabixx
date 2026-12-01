<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Canais</h2>
        <div class="wb-muted">WhatsApp, Telegram e chat do site — tudo cai em Atendimentos</div>
      </div>
      <q-btn v-if="isAdmin" color="primary" unelevated icon="add" label="Nova conexão" @click="openCreate" />
    </div>

    <q-banner v-if="!loading && isAdmin && !available.some((p) => isWhatsApp(p))" class="bg-orange-1 text-orange-10 rounded-borders q-mb-md">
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
            <q-avatar :color="statusInfo[c.status].color" text-color="white" :icon="chIcon[c.provider]" />
            <div class="q-ml-md col">
              <div class="text-subtitle1 text-weight-bold ellipsis">
                {{ c.name }}
                <q-icon v-if="c.isDefault" name="star" color="amber-7" size="18px"><q-tooltip>Conexão padrão</q-tooltip></q-icon>
              </div>
              <div class="text-caption wb-muted">{{ providerLabel[c.provider] }}</div>
              <q-chip dense :color="statusInfo[c.status].bg" :text-color="statusInfo[c.status].color" class="q-ml-none">
                {{ statusInfo[c.status].label }}
              </q-chip>
              <div v-if="c.phone" class="text-caption">{{ c.phone.startsWith('@') ? c.phone : `+${c.phone}` }}</div>
              <div v-if="c.provider === 'TELEGRAM'" class="text-caption wb-muted">Recebendo por {{ c.settings?.mode === 'webhook' ? 'aviso automático (webhook)' : 'busca automática a cada 15 segundos' }}</div>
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
                  <q-item v-if="c.status === 'CONNECTED' && isWhatsApp(c.provider)" v-close-popup clickable @click="openSend(c)"><q-item-section>Enviar mensagem de teste</q-item-section></q-item>
                  <q-separator />
                  <q-item v-close-popup clickable class="text-negative" @click="remove(c)"><q-item-section>Excluir conexão</q-item-section></q-item>
                </q-list>
              </q-menu>
            </q-btn>
          </q-card-section>
          <q-card-actions v-if="isAdmin" class="q-px-md q-pb-md">
            <q-btn v-if="c.provider === 'WEBCHAT'" color="primary" unelevated icon="code" label="Instalar no site" @click="openWebchat(c)" />
            <template v-else-if="isWhatsApp(c.provider)">
              <q-btn v-if="c.status !== 'CONNECTED'" color="primary" unelevated icon="qr_code_2" label="Conectar"
                :loading="busy === c.id" @click="connect(c)" />
              <q-btn v-else outline color="negative" icon="link_off" label="Desconectar" :loading="busy === c.id" @click="logout(c)" />
            </template>
            <q-btn v-else-if="c.status !== 'CONNECTED'" color="primary" unelevated icon="refresh" label="Reconectar" :loading="busy === c.id" @click="connect(c)" />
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
            <div class="text-caption wb-muted">Tipo de canal</div>
            <q-option-group v-model="form.provider" :options="providerOptions" color="primary" />
            <template v-if="form.provider === 'TELEGRAM'">
              <ol class="text-body2 q-pl-md q-my-none">
                <li>No Telegram, abra o <b>@BotFather</b> e envie <code>/newbot</code></li>
                <li>Escolha o nome e o usuário do bot</li>
                <li>Copie o <b>token</b> que ele mostrar e cole aqui</li>
              </ol>
              <q-input v-model="form.botToken" label="Token do bot" outlined autocomplete="off" placeholder="123456789:AA..." :rules="[(v) => /^\d{5,}:[\w-]{20,}$/.test((v || '').trim()) || 'Cole o token completo do @BotFather']" />
            </template>
            <template v-if="isMeta(form.provider)">
              <div class="text-caption wb-muted">
                {{ form.provider === 'WHATSAPP_CLOUD' ? 'No Gerenciador do WhatsApp (business.facebook.com), em API do WhatsApp, copie o ID do número e o ID da conta.' : 'Use o ID da página do Facebook' + (form.provider === 'INSTAGRAM' ? ' ligada à conta profissional do Instagram' : '') + '.' }}
                O token deve ser de um usuário do sistema com acesso permanente.
              </div>
              <q-input v-model="form.accessToken" type="password" label="Token de acesso" outlined autocomplete="off" :rules="[(v) => (v || '').trim().length >= 20 || 'Cole o token completo']" />
              <template v-if="form.provider === 'WHATSAPP_CLOUD'">
                <q-input v-model="form.phoneNumberId" label="ID do número" outlined :rules="[(v) => /^\d{5,30}$/.test((v || '').trim()) || 'Só dígitos']" />
                <q-input v-model="form.wabaId" label="ID da conta do WhatsApp Business" outlined :rules="[(v) => /^\d{5,30}$/.test((v || '').trim()) || 'Só dígitos']" />
              </template>
              <q-input v-else v-model="form.pageId" label="ID da página do Facebook" outlined :rules="[(v) => /^\d{5,30}$/.test((v || '').trim()) || 'Só dígitos']" />
            </template>
            <template v-if="form.provider === 'EMAIL'">
              <q-select v-model="mailPreset" :options="mailPresets" emit-value map-options outlined dense label="Provedor do e-mail" @update:model-value="applyMailPreset" />
              <q-input v-model="form.email.user" type="email" label="Endereço de e-mail" outlined dense autocomplete="off" />
              <q-input v-model="form.email.password" type="password" label="Senha (no Gmail/Outlook: senha de app)" outlined dense autocomplete="new-password" />
              <q-input v-model="form.email.fromName" label="Nome que aparece para o cliente (opcional)" outlined dense />
              <div class="row q-col-gutter-sm">
                <q-input v-model="form.email.imapHost" label="Servidor IMAP (receber)" outlined dense class="col-8" />
                <q-input v-model.number="form.email.imapPort" type="number" label="Porta" outlined dense class="col-4" />
                <q-input v-model="form.email.smtpHost" label="Servidor SMTP (enviar)" outlined dense class="col-8" />
                <q-input v-model.number="form.email.smtpPort" type="number" label="Porta" outlined dense class="col-4" />
              </div>
              <div class="row q-gutter-md"><q-checkbox v-model="form.email.imapSecure" label="IMAP com SSL" dense /><q-checkbox v-model="form.email.smtpSecure" label="SMTP com SSL" dense /></div>
            </template>
            <div v-if="form.provider === 'WEBCHAT'" class="text-caption wb-muted">Um balão de conversa no seu site. Depois de criar, você copia o código de instalação.</div>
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

    <!-- Chat do site: aparência e instalação -->
    <q-dialog v-model="webDialog">
      <q-card class="wb-card" style="width: 640px; max-width: 95vw">
        <q-card-section class="row items-center">
          <div class="text-h6 col">Chat do site — {{ web?.name }}</div>
          <q-btn flat round dense icon="close" v-close-popup aria-label="Fechar" />
        </q-card-section>
        <q-card-section v-if="webForm" class="q-pt-none q-gutter-md">
          <div class="text-subtitle2">1. Aparência</div>
          <div class="row q-col-gutter-sm">
            <q-input v-model="webForm.title" outlined dense label="Título" class="col-12 col-sm-6" />
            <q-input v-model="webForm.subtitle" outlined dense label="Subtítulo" class="col-12 col-sm-6" />
            <q-input v-model="webForm.welcome" outlined dense type="textarea" autogrow label="Mensagem de boas-vindas" class="col-12" />
            <div class="col-6 col-sm-3"><div class="text-caption wb-muted">Cor</div><input v-model="webForm.color" type="color" class="swatch" aria-label="Cor do chat" /></div>
            <q-select v-model="webForm.position" :options="[{ value: 'right', label: 'Canto direito' }, { value: 'left', label: 'Canto esquerdo' }]" emit-value map-options outlined dense label="Posição" class="col-6 col-sm-4" />
            <div class="col-12 col-sm-5 column"><q-toggle v-model="webForm.askName" label="Pedir o nome" dense /><q-toggle v-model="webForm.askPhone" label="Pedir o WhatsApp" dense /></div>
          </div>
          <div class="row justify-end"><q-btn unelevated color="primary" label="Salvar aparência" :loading="saving" @click="saveWebchat" /></div>
          <q-separator />
          <div class="text-subtitle2">2. Cole este código no seu site, antes de &lt;/body&gt;</div>
          <div class="code-box">{{ snippet }}</div>
          <div class="row q-gutter-sm">
            <q-btn outline color="primary" icon="content_copy" label="Copiar código" @click="copySnippet" />
            <q-btn flat color="primary" icon="open_in_new" label="Ver o chat" :href="previewUrl" target="_blank" />
          </div>
          <div class="text-caption wb-muted">As conversas chegam em Atendimentos. Funciona em WordPress, Wix, lojas virtuais e qualquer site onde dê para colar código.</div>
        </q-card-section>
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
import { copyToClipboard, useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { useAuth } from '@/stores/auth';

const $q = useQuasar();
const auth = useAuth();
const isAdmin = computed(() => auth.can('ADMIN'));

const providerLabel = { WUZAPI: 'WhatsApp (WuzAPI)', EVOLUTION: 'WhatsApp (Evolution API)', WHATSAPP_CLOUD: 'WhatsApp Oficial (API da Meta)', INSTAGRAM: 'Instagram', MESSENGER: 'Facebook Messenger', TELEGRAM: 'Telegram', WEBCHAT: 'Chat do site', EMAIL: 'E-mail' };
const chIcon = { WUZAPI: 'smartphone', EVOLUTION: 'smartphone', WHATSAPP_CLOUD: 'verified', INSTAGRAM: 'photo_camera', MESSENGER: 'facebook', TELEGRAM: 'send', WEBCHAT: 'language', EMAIL: 'mail' };
const isMeta = (p) => ['WHATSAPP_CLOUD', 'INSTAGRAM', 'MESSENGER'].includes(p);
const isWhatsApp = (p) => p === 'WUZAPI' || p === 'EVOLUTION';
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
const emailBlank = () => ({ user: '', password: '', fromName: '', imapHost: '', imapPort: 993, imapSecure: true, smtpHost: '', smtpPort: 587, smtpSecure: false });
const form = ref({ name: '', provider: null, botToken: '', accessToken: '', phoneNumberId: '', wabaId: '', pageId: '', email: emailBlank() });
const mailPresets = [
  { value: 'gmail', label: 'Gmail / Google Workspace', imapHost: 'imap.gmail.com', imapPort: 993, imapSecure: true, smtpHost: 'smtp.gmail.com', smtpPort: 465, smtpSecure: true },
  { value: 'outlook', label: 'Outlook / Microsoft 365', imapHost: 'outlook.office365.com', imapPort: 993, imapSecure: true, smtpHost: 'smtp.office365.com', smtpPort: 587, smtpSecure: false },
  { value: 'hostinger', label: 'Hostinger', imapHost: 'imap.hostinger.com', imapPort: 993, imapSecure: true, smtpHost: 'smtp.hostinger.com', smtpPort: 465, smtpSecure: true },
  { value: 'locaweb', label: 'Locaweb', imapHost: 'email-ssl.com.br', imapPort: 993, imapSecure: true, smtpHost: 'email-ssl.com.br', smtpPort: 465, smtpSecure: true },
  { value: 'custom', label: 'Outro' },
];
const mailPreset = ref('custom');
function applyMailPreset(v) {
  const p = mailPresets.find((x) => x.value === v);
  if (p?.imapHost) Object.assign(form.value.email, { imapHost: p.imapHost, imapPort: p.imapPort, imapSecure: p.imapSecure, smtpHost: p.smtpHost, smtpPort: p.smtpPort, smtpSecure: p.smtpSecure });
}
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
  form.value = { name: '', provider: available.value[0] || null, botToken: '', accessToken: '', phoneNumberId: '', wabaId: '', pageId: '', email: emailBlank() };
  mailPreset.value = 'custom';
  createDialog.value = true;
}

async function create() {
  saving.value = true;
  try {
    const { name, provider, botToken, accessToken, phoneNumberId, wabaId, pageId, email } = form.value;
    const extra = provider === 'TELEGRAM' ? { botToken: botToken.trim() }
      : provider === 'WHATSAPP_CLOUD' ? { accessToken: accessToken.trim(), phoneNumberId: phoneNumberId.trim(), wabaId: wabaId.trim() }
        : isMeta(provider) ? { accessToken: accessToken.trim(), pageId: pageId.trim() }
          : provider === 'EMAIL' ? { email: { ...email, imapPort: Number(email.imapPort), smtpPort: Number(email.smtpPort), fromName: email.fromName || undefined } } : {};
    const { data } = await api.post('/connections', { name, provider, ...extra });
    replace(data);
    createDialog.value = false;
    const msg = { TELEGRAM: `Bot ${data.phone ?? ''} conectado. Mande uma mensagem para ele no Telegram para testar.`, WEBCHAT: 'Chat do site criado. Agora copie o código de instalação.', WHATSAPP_CLOUD: 'Número oficial conectado. Veja os modelos em Cadastros → Templates WhatsApp.', INSTAGRAM: `Instagram ${data.phone ?? ''} conectado.`, MESSENGER: 'Página do Facebook conectada.', EMAIL: 'Caixa de e-mail conectada. Os e-mails novos viram atendimentos em até 15 segundos.' }[provider];
    $q.notify({ type: 'positive', message: msg ?? 'Conexão criada. Clique em Conectar para ler o QR Code.' });
    if (provider === 'WEBCHAT') openWebchat(data);
  } catch (e) {
    fail(e);
  } finally {
    saving.value = false;
  }
}

// ---------- Chat do site ----------
const webDialog = ref(false);
const web = ref(null);
const webForm = ref(null);
const apiBase = `${window.location.origin}/api`;
// "<\/script>" escrito assim para não encerrar o bloco <script> deste arquivo.
const snippet = computed(() => (web.value ? `<script src="${apiBase}/webchat.js?key=${web.value.widgetKey}" async><\/script>` : ''));
const previewUrl = computed(() => (web.value ? `${window.location.origin}/#/webchat/${web.value.widgetKey}` : ''));
function openWebchat(c) {
  web.value = c;
  webForm.value = { ...c.settings };
  webDialog.value = true;
}
async function saveWebchat() {
  saving.value = true;
  try {
    const { data } = await api.put(`/connections/${web.value.id}`, { settings: webForm.value });
    replace(data);
    web.value = data;
    $q.notify({ type: 'positive', message: 'Aparência salva' });
  } catch (e) {
    fail(e);
  } finally {
    saving.value = false;
  }
}
async function copySnippet() {
  await copyToClipboard(snippet.value);
  $q.notify({ type: 'positive', message: 'Código copiado' });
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
  if (!again && isWhatsApp(c.provider)) qrDialog.value = true;
  try {
    const { data } = await api.post(`/connections/${c.id}/connect`);
    replace(data);
    if (data.status === 'CONNECTED') {
      qrDialog.value = false;
      $q.notify({ type: 'positive', message: 'Já está conectado.' });
    } else if (isWhatsApp(c.provider)) startPolling();
    else $q.notify({ type: 'warning', message: 'Não foi possível conectar. Confira se o bot ainda existe no @BotFather.' });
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

<style scoped>
.code-box { font-family: ui-monospace, Consolas, monospace; font-size: 12px; background: #1e1f29; color: #e8e6ff; border-radius: 10px; padding: 12px; word-break: break-all; }
.swatch { width: 48px; height: 36px; border: none; background: none; padding: 0; cursor: pointer; }
</style>
