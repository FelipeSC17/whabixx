<template>
  <q-page class="tickets-page row no-wrap">
    <!-- Lista de conversas -->
    <aside class="ticket-list column no-wrap" :class="{ 'gt-sm': !!selectedId }">
      <q-tabs v-model="tab" dense align="justify" active-color="primary" indicator-color="primary" class="q-pt-sm">
        <q-tab name="PENDING" no-caps>
          <span>Aguardando <q-badge v-if="counts.PENDING" color="orange-8" :label="counts.PENDING" /></span>
        </q-tab>
        <q-tab name="OPEN" no-caps>
          <span>Atendendo <q-badge v-if="counts.OPEN" color="primary" :label="counts.OPEN" /></span>
        </q-tab>
        <q-tab name="CLOSED" no-caps label="Encerrados" />
      </q-tabs>
      <div class="q-pa-sm row no-wrap q-gutter-x-sm">
        <q-input v-model="search" class="col" dense outlined debounce="350" placeholder="Buscar nome ou número" clearable>
          <template #prepend><q-icon name="search" /></template>
        </q-input>
        <q-select v-if="tags.length" v-model="tagFilter" :options="tagOptions" emit-value map-options clearable dense outlined
          options-dense style="min-width: 120px" label="Etiqueta" />
      </div>
      <q-scroll-area class="col">
        <div v-if="loadingList" class="q-pa-lg text-center"><q-spinner color="primary" /></div>
        <div v-else-if="!tickets.length" class="q-pa-lg text-center wb-muted">{{ emptyText }}</div>
        <q-list separator>
          <q-item v-for="t in tickets" :key="t.id" clickable :active="t.id === selectedId" active-class="bg-indigo-1"
            @click="select(t.id)">
            <q-item-section avatar>
              <q-avatar color="indigo-2" text-color="indigo-9">
                {{ initial(t.contact.name) }}
                <q-badge v-if="channelIcon(t.contact.number) !== 'smartphone'" floating rounded color="white" text-color="primary" class="ch-badge"><q-icon :name="channelIcon(t.contact.number)" size="12px" /></q-badge>
              </q-avatar>
            </q-item-section>
            <q-item-section>
              <q-item-label class="text-weight-bold ellipsis">
                {{ t.contact.name }}
                <q-icon v-if="t.botFlowId" name="smart_toy" color="primary" size="16px"><q-tooltip>Com o chatbot</q-tooltip></q-icon>
              </q-item-label>
              <q-item-label caption lines="1">{{ t.lastMessage || 'Sem mensagens' }}</q-item-label>
              <q-item-label v-if="t.contact.tags?.length" caption class="row q-gutter-x-xs">
                <q-badge v-for="tg in t.contact.tags" :key="tg.id" :style="{ background: tg.color }" :label="tg.name" />
              </q-item-label>
              <q-item-label v-if="t.queue || t.user" caption class="row items-center q-gutter-x-xs">
                <q-badge v-if="t.queue" :style="{ background: t.queue.color }" :label="t.queue.name" />
                <span v-if="t.user && tab !== 'PENDING'" class="wb-muted">· {{ t.user.name }}</span>
              </q-item-label>
            </q-item-section>
            <q-item-section side top class="items-end">
              <q-item-label caption>{{ shortTime(t.lastMessageAt) }}</q-item-label>
              <q-badge v-if="t.unreadCount" rounded color="positive" :label="t.unreadCount" class="q-mt-xs" />
            </q-item-section>
          </q-item>
        </q-list>
      </q-scroll-area>
    </aside>

    <!-- Conversa -->
    <section class="col column no-wrap chat" :class="{ 'gt-sm': !selectedId }">
      <div v-if="!ticket" class="col column items-center justify-center wb-muted">
        <q-icon name="forum" size="56px" color="grey-5" />
        <div class="q-mt-sm">Escolha uma conversa à esquerda</div>
      </div>
      <template v-else>
        <header class="chat-header row items-center no-wrap q-px-md q-py-sm">
          <q-btn flat round dense icon="arrow_back" class="lt-md q-mr-sm" aria-label="Voltar para a lista" @click="select(null)" />
          <q-avatar color="indigo-2" text-color="indigo-9">{{ initial(ticket.contact.name) }}</q-avatar>
          <div class="q-ml-sm col ellipsis">
            <div class="text-weight-bold ellipsis">{{ ticket.contact.name }}</div>
            <div class="text-caption wb-muted">
              <span v-if="ticket.subject" class="text-weight-medium">{{ ticket.subject }} · </span>{{ fmtAddress(ticket.contact.number) }}<span v-if="ticket.connection"> · {{ ticket.connection.name }}</span>
              <span v-if="ticket.user"> · com {{ ticket.user.name }}</span>
            </div>
            <div class="row items-center q-gutter-x-xs q-mt-xs">
              <q-badge v-for="tg in ticket.contact.tags" :key="tg.id" :style="{ background: tg.color }" :label="tg.name" />
              <q-btn v-if="tags.length" flat dense round size="sm" icon="sell" aria-label="Etiquetas do contato">
                <q-tooltip>Etiquetas</q-tooltip>
                <q-menu>
                  <q-list dense style="min-width: 200px">
                    <q-item v-for="tg in tags" :key="tg.id" tag="label" clickable>
                      <q-item-section avatar>
                        <q-checkbox :model-value="ticket.contact.tags.some((x) => x.id === tg.id)" dense @update:model-value="toggleTag(tg)" />
                      </q-item-section>
                      <q-item-section><q-badge :style="{ background: tg.color }" :label="tg.name" /></q-item-section>
                    </q-item>
                  </q-list>
                </q-menu>
              </q-btn>
            </div>
          </div>
          <q-btn v-if="ticket.status === 'PENDING'" unelevated color="primary" icon="play_arrow" label="Atender" :loading="acting" @click="act('accept')" />
          <template v-if="ticket.status !== 'CLOSED'">
            <q-btn flat round icon="swap_horiz" aria-label="Transferir" @click="openTransfer"><q-tooltip>Transferir</q-tooltip></q-btn>
            <q-btn flat round icon="check_circle" color="positive" aria-label="Encerrar" @click="openClose"><q-tooltip>Encerrar</q-tooltip></q-btn>
          </template>
          <q-btn v-else unelevated color="primary" icon="replay" label="Reabrir" :loading="acting" @click="act('reopen')" />
        </header>

        <q-scroll-area ref="scroller" class="col messages">
          <div class="q-pa-md column q-gutter-y-sm">
            <div v-if="hasMore" class="text-center">
              <q-btn flat dense no-caps color="primary" label="Carregar mensagens anteriores" :loading="loadingOlder" @click="loadOlder" />
            </div>
            <div v-for="m in messages" :key="m.id" class="row" :class="m.fromMe ? 'justify-end' : 'justify-start'">
              <div class="bubble" :class="m.fromMe ? 'mine' : 'theirs'">
                <div v-if="m.fromMe && m.senderName" class="text-caption text-weight-bold text-primary">{{ m.senderName }}</div>
                <div class="body">{{ m.body }}</div>
                <div class="text-caption text-right wb-muted q-mt-xs">{{ time(m.createdAt) }}</div>
              </div>
            </div>
          </div>
        </q-scroll-area>

        <footer class="composer q-pa-sm">
          <q-banner v-if="ticket.status === 'CLOSED'" dense class="bg-grey-2 rounded-borders">
            Atendimento encerrado{{ ticket.closeReason ? ` — ${ticket.closeReason}` : '' }}. Reabra para responder.
          </q-banner>
          <div v-else class="row items-end no-wrap q-gutter-sm">
            <q-input v-model="draft" class="col" outlined dense autogrow type="textarea" :input-style="{ maxHeight: '140px' }"
              placeholder="Escreva uma mensagem — / para respostas rápidas" @keydown="onKey">
              <q-menu v-model="showReplies" no-focus no-parent-event anchor="top left" self="bottom left" fit>
                <q-list dense style="max-height: 240px">
                  <q-item v-for="r in replyMatches" :key="r.id" clickable @click="useReply(r)">
                    <q-item-section>
                      <q-item-label class="text-weight-bold">/{{ r.shortcut }}</q-item-label>
                      <q-item-label caption lines="2">{{ r.message }}</q-item-label>
                    </q-item-section>
                  </q-item>
                </q-list>
              </q-menu>
            </q-input>
            <q-btn v-if="ticket.connection?.provider === 'WHATSAPP_CLOUD'" round flat color="primary" icon="article" aria-label="Enviar modelo" @click="openTemplate">
              <q-tooltip>Enviar modelo (WhatsApp Oficial)</q-tooltip>
            </q-btn>
            <q-btn round flat color="primary" icon="pix" aria-label="Enviar chave Pix" @click="openPix">
              <q-tooltip>Enviar chave Pix</q-tooltip>
            </q-btn>
            <q-btn v-if="aiAvailable" round flat color="primary" icon="auto_awesome" aria-label="Sugerir resposta com IA" :loading="suggesting" @click="suggest">
              <q-tooltip>Sugerir resposta com IA</q-tooltip>
            </q-btn>
            <q-btn round unelevated color="primary" icon="send" aria-label="Enviar" :loading="sending" :disable="!draft.trim()" @click="send" />
          </div>
        </footer>
      </template>
    </section>

    <!-- Transferir -->
    <q-dialog v-model="transferDialog">
      <q-card class="wb-card" style="width: 400px; max-width: 95vw">
        <q-card-section class="text-h6">Transferir atendimento</q-card-section>
        <q-card-section class="q-gutter-md">
          <q-select v-model="transfer.queueId" :options="queueOptions" emit-value map-options clearable label="Fila" outlined />
          <q-select v-model="transfer.userId" :options="userOptions" emit-value map-options clearable label="Atendente (opcional)" outlined
            hint="Sem atendente, a conversa volta para 'Aguardando' na fila escolhida" />
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancelar" v-close-popup />
          <q-btn color="primary" unelevated label="Transferir" :loading="acting" :disable="!transfer.queueId && !transfer.userId" @click="doTransfer" />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <!-- Modelo do WhatsApp Oficial -->
    <q-dialog v-model="tplDialog">
      <q-card class="wb-card" style="width: 460px; max-width: 95vw">
        <q-card-section class="text-h6">Enviar modelo</q-card-section>
        <q-card-section class="q-gutter-md">
          <div v-if="!templates.length" class="wb-muted">Nenhum modelo aprovado para este número. Veja em Cadastros → Templates WhatsApp.</div>
          <template v-else>
            <q-select v-model="tpl.id" :options="templates.map((t) => ({ value: t.id, label: t.name }))" emit-value map-options outlined label="Modelo" @update:model-value="pickTemplate" />
            <div v-if="tplBody" class="farewell-preview">{{ tplPreview }}</div>
            <q-input v-for="(v, i) in tpl.params" :key="i" v-model="tpl.params[i]" outlined dense :label="`Valor de {{${i + 1}}}`" />
          </template>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancelar" v-close-popup />
          <q-btn color="primary" unelevated icon="send" label="Enviar" :loading="sendingTpl" :disable="!tpl.id || tpl.params.some((p) => !p.trim())" @click="sendTemplate" />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <!-- Pix -->
    <q-dialog v-model="pixDialog">
      <q-card class="wb-card" style="width: 420px; max-width: 95vw">
        <q-card-section class="text-h6">Enviar Pix</q-card-section>
        <q-card-section class="q-gutter-md">
          <div v-if="!pixKeys.length" class="wb-muted">
            Nenhuma chave Pix cadastrada.
            <router-link v-if="auth.can('ADMIN')" to="/chaves-pix">Cadastrar agora</router-link>
            <span v-else>Peça ao administrador para cadastrar em Cadastros → Chaves Pix.</span>
          </div>
          <template v-else>
            <q-select v-model="pix.keyId" :options="pixKeys.map((k) => ({ value: k.id, label: `${k.label} — ${k.key}` }))" emit-value map-options outlined label="Chave" />
            <q-input v-model="pix.amount" outlined label="Valor (opcional)" prefix="R$" inputmode="decimal" hint="Com valor, o cliente recebe também o Pix copia e cola" />
            <q-input v-model="pix.note" outlined label="Observação (opcional)" placeholder="Ex.: referente ao pedido 123" />
          </template>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancelar" v-close-popup />
          <q-btn color="primary" unelevated icon="send" label="Enviar" :loading="sendingPix" :disable="!pix.keyId" @click="sendPix" />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <!-- Encerrar -->
    <q-dialog v-model="closeDialog">
      <q-card class="wb-card" style="width: 400px; max-width: 95vw">
        <q-card-section class="text-h6">Encerrar atendimento</q-card-section>
        <q-card-section>
          <q-select v-model="closeReason" :options="reasonOptions" outlined use-input fill-input hide-selected input-debounce="0"
            new-value-mode="add-unique" :label="requireReason ? 'Motivo (obrigatório)' : 'Motivo (opcional)'"
            hint="Escolha da lista ou digite e tecle Enter" @filter="filterReasons" />
          <q-select v-model="farewellId" :options="farewellOptions" emit-value map-options outlined label="Mensagem de despedida" class="q-mt-md" />
          <div v-if="farewellPreview" class="farewell-preview q-mt-sm">{{ farewellPreview }}</div>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancelar" v-close-popup />
          <q-btn color="positive" unelevated label="Encerrar" :loading="acting" :disable="requireReason && !closeReason" @click="doClose" />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { channelIcon, fmtAddress } from '@/utils/format';
import { useAuth } from '@/stores/auth';
import { getSocket } from '@/socket';

const $q = useQuasar();
const auth = useAuth();
const route = useRoute();
const router = useRouter();

const tab = ref(['PENDING', 'OPEN', 'CLOSED'].includes(route.query.tab) ? route.query.tab : 'OPEN');
const search = ref('');
const tickets = ref([]);
const counts = ref({ PENDING: 0, OPEN: 0 });
const loadingList = ref(false);
const selectedId = ref(route.query.t ? Number(route.query.t) : null);
const ticket = ref(null);
const messages = ref([]);
const hasMore = ref(false);
const loadingOlder = ref(false);
const draft = ref('');
const sending = ref(false);
const acting = ref(false);
const scroller = ref(null);
const quickReplies = ref([]);
const transferDialog = ref(false);
const transfer = ref({ queueId: null, userId: null });
const queueOptions = ref([]);
const userOptions = ref([]);
const closeDialog = ref(false);
const closeReason = ref(null);
const tags = ref([]);
const tagFilter = ref(null);
const tagOptions = computed(() => tags.value.map((t) => ({ value: t.id, label: t.name })));
const reasons = ref([]);
const reasonOptions = ref([]);
const requireReason = ref(false);

const isManager = computed(() => auth.can('SUPERVISOR'));
const emptyText = computed(() => ({ PENDING: 'Ninguém aguardando', OPEN: 'Nenhuma conversa em atendimento', CLOSED: 'Nenhum atendimento encerrado' })[tab.value]);
const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });
const initial = (n) => (n || '?').trim().charAt(0).toUpperCase();
const time = (d) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
function shortTime(d) {
  const dt = new Date(d);
  return dt.toDateString() === new Date().toDateString() ? time(d) : dt.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

async function loadList() {
  loadingList.value = true;
  try {
    const [l, c] = await Promise.all([
      api.get('/tickets', { params: { status: tab.value, search: search.value || undefined, tagId: tagFilter.value || undefined } }),
      api.get('/tickets/counts'),
    ]);
    tickets.value = l.data;
    counts.value = c.data;
  } catch (e) {
    fail(e);
  } finally {
    loadingList.value = false;
  }
}

function scrollBottom() {
  nextTick(() => scroller.value?.setScrollPercentage('vertical', 1, 150));
}

async function openTicket(id) {
  ticket.value = null;
  messages.value = [];
  if (!id) return;
  try {
    const [t, m] = await Promise.all([api.get(`/tickets/${id}`), api.get(`/tickets/${id}/messages`)]);
    ticket.value = t.data;
    messages.value = m.data;
    hasMore.value = m.data.length >= 60;
    scrollBottom();
    if (t.data.unreadCount && (t.data.userId === auth.user.id || isManager.value)) api.post(`/tickets/${id}/read`).catch(() => {});
  } catch (e) {
    fail(e);
  }
}

async function loadOlder() {
  if (!messages.value.length) return;
  loadingOlder.value = true;
  try {
    const { data } = await api.get(`/tickets/${ticket.value.id}/messages`, { params: { beforeId: messages.value[0].id } });
    messages.value = [...data, ...messages.value];
    hasMore.value = data.length >= 60;
  } catch (e) {
    fail(e);
  } finally {
    loadingOlder.value = false;
  }
}

function select(id) {
  selectedId.value = id;
  router.replace({ query: { ...route.query, tab: tab.value, t: id || undefined } });
}

async function send() {
  const body = draft.value.trim();
  if (!body || sending.value) return;
  sending.value = true;
  try {
    const { data } = await api.post(`/tickets/${ticket.value.id}/messages`, { body });
    if (!messages.value.some((m) => m.id === data.id)) messages.value.push(data);
    draft.value = '';
    scrollBottom();
  } catch (e) {
    fail(e);
  } finally {
    sending.value = false;
  }
}

// Sugestão de resposta com IA: preenche o campo para o atendente revisar antes de enviar.
const aiAvailable = ref(false);
const suggesting = ref(false);
async function suggest() {
  suggesting.value = true;
  try {
    const { data } = await api.post(`/tickets/${ticket.value.id}/suggest-reply`);
    draft.value = data.suggestion;
    $q.notify({ type: 'info', message: 'Sugestão pronta. Revise antes de enviar.', icon: 'auto_awesome' });
  } catch (e) {
    fail(e);
  } finally {
    suggesting.value = false;
  }
}

// Respostas rápidas: digite "/" + atalho.
const replyQuery = computed(() => (draft.value.startsWith('/') ? draft.value.slice(1).toLowerCase() : null));
const replyMatches = computed(() =>
  replyQuery.value === null ? [] : quickReplies.value.filter((r) => r.shortcut.includes(replyQuery.value)).slice(0, 8),
);
const showReplies = computed({ get: () => replyMatches.value.length > 0, set: () => {} });
function useReply(r) {
  draft.value = r.message;
}
function onKey(e) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    if (replyMatches.value.length === 1 && replyQuery.value !== null) useReply(replyMatches.value[0]);
    else send();
  }
}

async function act(action, payload) {
  acting.value = true;
  try {
    const { data } = await api.post(`/tickets/${ticket.value.id}/${action}`, payload);
    ticket.value = data;
    if (action === 'accept' || action === 'reopen') {
      tab.value = 'OPEN';
      select(data.id);
    }
    return data;
  } catch (e) {
    fail(e);
  } finally {
    acting.value = false;
  }
}

async function openTransfer() {
  transfer.value = { queueId: ticket.value.queueId, userId: null };
  transferDialog.value = true;
  try {
    const [q, u] = await Promise.all([api.get('/queues'), api.get('/users/directory')]);
    queueOptions.value = q.data.map((x) => ({ value: x.id, label: x.name }));
    userOptions.value = u.data.map((x) => ({ value: x.id, label: x.name }));
  } catch (e) {
    fail(e);
  }
}
async function doTransfer() {
  const payload = {};
  if (transfer.value.queueId !== undefined) payload.queueId = transfer.value.queueId;
  payload.userId = transfer.value.userId || null;
  if (await act('transfer', payload)) {
    transferDialog.value = false;
    $q.notify({ type: 'positive', message: 'Atendimento transferido' });
    if (payload.userId !== auth.user.id && !isManager.value) select(null);
  }
}
// ---------- Modelo (WhatsApp Oficial) ----------
const tplDialog = ref(false);
const templates = ref([]);
const tpl = ref({ id: null, params: [] });
const sendingTpl = ref(false);
const tplBody = computed(() => (templates.value.find((t) => t.id === tpl.value.id)?.components || []).find((c) => c.type === 'BODY')?.text ?? '');
const tplPreview = computed(() => tplBody.value.replace(/\{\{(\d+)\}\}/g, (m, n) => tpl.value.params[Number(n) - 1] || m));
async function openTemplate() {
  tpl.value = { id: null, params: [] };
  tplDialog.value = true;
  try {
    templates.value = (await api.get('/templates', { params: { connectionId: ticket.value.connection.id, approved: true } })).data;
  } catch (e) {
    fail(e);
  }
}
function pickTemplate() {
  const nums = [...tplBody.value.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
  tpl.value.params = Array.from({ length: nums.length ? Math.max(...nums) : 0 }, (_, i) => (i === 0 ? ticket.value.contact.name.split(' ')[0] : ''));
}
async function sendTemplate() {
  sendingTpl.value = true;
  try {
    const { data } = await api.post(`/tickets/${ticket.value.id}/template`, { templateId: tpl.value.id, params: tpl.value.params.map((p) => p.trim()) });
    if (!messages.value.some((m) => m.id === data.id)) messages.value.push(data);
    scrollBottom();
    tplDialog.value = false;
  } catch (e) {
    fail(e);
  } finally {
    sendingTpl.value = false;
  }
}

// ---------- Pix ----------
const pixDialog = ref(false);
const pixKeys = ref([]);
const pix = ref({ keyId: null, amount: '', note: '' });
const sendingPix = ref(false);
async function openPix() {
  pix.value = { keyId: null, amount: '', note: '' };
  pixDialog.value = true;
  try {
    pixKeys.value = (await api.get('/pix-keys')).data;
    pix.value.keyId = pixKeys.value[0]?.id ?? null;
  } catch (e) {
    fail(e);
  }
}
async function sendPix() {
  const raw = String(pix.value.amount || '').replace(/\./g, '').replace(',', '.').trim();
  const amountCents = raw ? Math.round(Number(raw) * 100) : undefined;
  if (raw && (!amountCents || amountCents <= 0)) return $q.notify({ type: 'warning', message: 'Valor inválido. Use, por exemplo, 45,90' });
  sendingPix.value = true;
  try {
    const { data } = await api.post(`/tickets/${ticket.value.id}/pix`, { pixKeyId: pix.value.keyId, amountCents, note: pix.value.note || undefined });
    if (!messages.value.some((m) => m.id === data.id)) messages.value.push(data);
    scrollBottom();
    pixDialog.value = false;
  } catch (e) {
    fail(e);
  } finally {
    sendingPix.value = false;
  }
}

// ---------- Despedida ----------
const farewells = ref([]);
const farewellId = ref(null);
const farewellOptions = computed(() => [{ value: null, label: 'Não enviar despedida' }, ...farewells.value.map((f) => ({ value: f.id, label: f.isDefault ? `${f.title} (padrão)` : f.title }))]);
const farewellPreview = computed(() => {
  const f = farewells.value.find((x) => x.id === farewellId.value);
  if (!f || !ticket.value) return '';
  const name = ticket.value.contact.name;
  return f.body.replace(/\{\{\s*nome\s*\}\}/gi, name).replace(/\{\{\s*primeiro_nome\s*\}\}/gi, name.trim().split(/\s+/)[0]);
});

async function openClose() {
  closeReason.value = null;
  closeDialog.value = true;
  try {
    const [r, s, fw] = await Promise.all([api.get('/closing-reasons', { params: { active: 'true' } }), api.get('/tenant-settings'), api.get('/farewells')]);
    reasons.value = r.data.map((x) => x.name);
    reasonOptions.value = reasons.value;
    requireReason.value = s.data.requireCloseReason;
    farewells.value = fw.data;
    farewellId.value = fw.data.find((f) => f.isDefault)?.id ?? null;
  } catch (e) {
    fail(e);
  }
}
function filterReasons(val, update) {
  update(() => {
    const v = val.toLowerCase();
    reasonOptions.value = reasons.value.filter((r) => r.toLowerCase().includes(v));
  });
}
async function toggleTag(tg) {
  const c = ticket.value.contact;
  const has = c.tags.some((x) => x.id === tg.id);
  const tagIds = has ? c.tags.filter((x) => x.id !== tg.id).map((x) => x.id) : [...c.tags.map((x) => x.id), tg.id];
  try {
    onContact((await api.put(`/contacts/${c.id}/tags`, { tagIds })).data);
  } catch (e) {
    fail(e);
  }
}
function onContact(contact) {
  for (const t of tickets.value) if (t.contact.id === contact.id) t.contact = contact;
  if (ticket.value?.contact.id === contact.id) ticket.value = { ...ticket.value, contact };
}
async function doClose() {
  if (await act('close', { reason: closeReason.value || undefined, farewellId: farewellId.value || undefined })) {
    closeDialog.value = false;
    closeReason.value = null;
    $q.notify({ type: 'positive', message: 'Atendimento encerrado' });
  }
}

// ---------- Tempo real ----------
function visibleInTab(t) {
  if (t.status !== tab.value) return false;
  if (isManager.value || t.status === 'PENDING') return true;
  return t.userId === auth.user.id;
}
function onTicket(t) {
  const i = tickets.value.findIndex((x) => x.id === t.id);
  if (visibleInTab(t) && (!search.value || t.contact.name.toLowerCase().includes(search.value.toLowerCase()) || t.contact.number.includes(search.value))) {
    if (i >= 0) tickets.value.splice(i, 1);
    tickets.value.unshift(t);
  } else if (i >= 0) tickets.value.splice(i, 1);
  if (ticket.value?.id === t.id) ticket.value = t;
  api.get('/tickets/counts').then((r) => (counts.value = r.data)).catch(() => {});
}
function onMessage({ ticketId, message }) {
  if (ticket.value?.id !== ticketId || messages.value.some((m) => m.id === message.id)) return;
  messages.value.push(message);
  scrollBottom();
  if (!message.fromMe && (ticket.value.userId === auth.user.id || isManager.value)) api.post(`/tickets/${ticketId}/read`).catch(() => {});
}

const socket = getSocket();
onMounted(() => {
  socket.on('ticket:update', onTicket);
  socket.on('message:new', onMessage);
  socket.on('contact:update', onContact);
  socket.on('tickets:bulk', loadList);
  api.get('/tags').then((r) => (tags.value = r.data)).catch(() => {});
  api.get('/ai/status').then((r) => (aiAvailable.value = r.data.available)).catch(() => {});
  loadList();
  openTicket(selectedId.value);
  api.get('/quick-replies').then((r) => (quickReplies.value = r.data)).catch(() => {});
});
onBeforeUnmount(() => {
  socket.off('ticket:update', onTicket);
  socket.off('message:new', onMessage);
  socket.off('contact:update', onContact);
  socket.off('tickets:bulk', loadList);
});

watch([tab, search, tagFilter], () => {
  router.replace({ query: { ...route.query, tab: tab.value } });
  loadList();
});
watch(selectedId, openTicket);
</script>

<style scoped>
.tickets-page { height: calc(100vh - 50px); }
.ticket-list { width: 360px; min-width: 300px; border-right: 1px solid #e6e8f0; background: #fff; }
.chat { background: #f4f5fb; min-width: 0; }
.chat-header { background: #fff; border-bottom: 1px solid #e6e8f0; gap: 6px; }
.messages { background: #efeef8; }
.bubble { max-width: min(72%, 560px); padding: 8px 12px; border-radius: 14px; box-shadow: 0 1px 2px rgba(24, 33, 52, 0.08); }
.bubble.mine { background: #e5dcff; border-bottom-right-radius: 4px; }
.bubble.theirs { background: #fff; border-bottom-left-radius: 4px; }
.bubble .body { white-space: pre-wrap; word-break: break-word; }
.composer { background: var(--wb-surface, #fff); border-top: 1px solid #e6e8f0; }
.farewell-preview { background: #e8f7ee; color: #1d3b2a; border-radius: 4px 12px 12px 12px; padding: 8px 12px; white-space: pre-wrap; font-size: 13px; }
@media (max-width: 1023px) { .ticket-list { width: 100%; } }
</style>
