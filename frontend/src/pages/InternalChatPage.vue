<template>
  <q-page class="chat-page row no-wrap">
    <!-- Conversas -->
    <div class="rooms column no-wrap" :class="{ 'gt-xs-only': current && $q.screen.xs }">
      <div class="q-pa-md row items-center no-wrap">
        <div class="col text-h6 text-weight-bold">Chat Interno</div>
        <q-btn flat round dense icon="edit_square" aria-label="Nova conversa" @click="newDialog = true"><q-tooltip>Nova conversa</q-tooltip></q-btn>
      </div>
      <div class="q-px-md q-pb-sm">
        <q-input v-model="filter" outlined dense placeholder="Buscar conversa" clearable>
          <template #prepend><q-icon name="search" /></template>
        </q-input>
      </div>
      <q-list class="col scroll">
        <q-item v-for="r in shownRooms" :key="r.id" clickable :active="current?.id === r.id" active-class="room-active" @click="openRoom(r)">
          <q-item-section avatar>
            <q-avatar :color="r.isGroup ? 'secondary' : 'primary'" text-color="white" size="40px">
              <q-icon v-if="r.isGroup" name="groups" />
              <template v-else>{{ initials(r.name) }}</template>
              <q-badge v-if="r.online" floating rounded color="positive" class="online-dot" />
            </q-avatar>
          </q-item-section>
          <q-item-section>
            <q-item-label class="text-weight-medium ellipsis">{{ r.name }}</q-item-label>
            <q-item-label caption class="ellipsis">{{ r.last ? `${r.last.mine ? 'Você: ' : ''}${r.last.body}` : 'Sem mensagens' }}</q-item-label>
          </q-item-section>
          <q-item-section side top>
            <q-item-label caption>{{ r.last ? when(r.last.at) : '' }}</q-item-label>
            <q-badge v-if="r.unread" rounded color="negative" :label="r.unread" />
          </q-item-section>
        </q-item>
        <div v-if="loaded && !rooms.length" class="q-pa-lg text-center wb-muted">
          Nenhuma conversa ainda.<br />
          <q-btn flat no-caps color="primary" label="Começar uma conversa" @click="newDialog = true" />
        </div>
      </q-list>
    </div>

    <!-- Mensagens -->
    <div class="col column no-wrap messages-pane">
      <template v-if="current">
        <div class="pane-head row items-center no-wrap q-px-md">
          <q-btn v-if="$q.screen.xs" flat round dense icon="arrow_back" aria-label="Voltar" class="q-mr-sm" @click="current = null" />
          <div class="col">
            <div class="text-subtitle1 text-weight-bold">{{ current.name }}</div>
            <div class="text-caption wb-muted ellipsis">
              {{ current.isGroup ? current.members.map((m) => m.name).join(', ') : current.online ? 'Online agora' : 'Offline' }}
            </div>
          </div>
        </div>
        <div ref="scroller" class="col scroll q-pa-md msgs">
          <div v-if="hasMore" class="text-center q-mb-sm"><q-btn flat dense no-caps size="sm" label="Ver mensagens anteriores" @click="loadOlder" /></div>
          <div v-for="m in messages" :key="m.id" class="row q-mb-sm" :class="m.userId === me ? 'justify-end' : 'justify-start'">
            <div class="bubble" :class="m.userId === me ? 'mine' : 'theirs'">
              <div v-if="current.isGroup && m.userId !== me" class="text-caption text-weight-bold text-primary">{{ nameOf(m.userId) }}</div>
              <div class="body">{{ m.body }}</div>
              <div class="text-caption time">{{ time(m.createdAt) }}</div>
            </div>
          </div>
        </div>
        <div class="composer row items-end no-wrap q-pa-sm q-gutter-sm">
          <q-input v-model="draft" class="col" outlined dense autogrow placeholder="Escreva uma mensagem (Enter envia, Shift+Enter quebra linha)" @keydown.enter.exact.prevent="send" />
          <q-btn round unelevated color="primary" icon="send" aria-label="Enviar" :disable="!draft.trim()" :loading="sending" @click="send" />
        </div>
      </template>
      <div v-else class="col flex flex-center wb-muted column">
        <q-icon name="forum" size="48px" class="q-mb-sm" />
        Escolha uma conversa ou comece uma nova.
      </div>
    </div>

    <!-- Nova conversa -->
    <q-dialog v-model="newDialog">
      <q-card class="wb-card" style="width: 440px; max-width: 95vw">
        <q-card-section class="text-h6">Nova conversa</q-card-section>
        <q-card-section class="q-pt-none">
          <q-tabs v-model="newMode" dense align="left" active-color="primary" indicator-color="primary" class="q-mb-md">
            <q-tab name="direct" label="Com uma pessoa" no-caps />
            <q-tab name="group" label="Grupo" no-caps />
          </q-tabs>
          <q-list v-if="newMode === 'direct'" separator class="people">
            <q-item v-for="u in others" :key="u.id" clickable @click="startDirect(u)">
              <q-item-section avatar><q-avatar color="primary" text-color="white" size="34px">{{ initials(u.name) }}</q-avatar></q-item-section>
              <q-item-section>{{ u.name }}</q-item-section>
            </q-item>
          </q-list>
          <div v-else class="q-gutter-md">
            <q-input v-model="groupName" outlined dense label="Nome do grupo" />
            <q-select v-model="groupUsers" :options="others.map((u) => ({ value: u.id, label: u.name }))" emit-value map-options multiple use-chips outlined label="Participantes" />
            <q-btn unelevated color="primary" label="Criar grupo" class="full-width" :disable="!groupName || !groupUsers.length" @click="createGroup" />
          </div>
        </q-card-section>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { useAuth } from '@/stores/auth';
import { getSocket } from '@/socket';

const $q = useQuasar();
const auth = useAuth();
const me = computed(() => auth.user?.id);
const rooms = ref([]);
const loaded = ref(false);
const filter = ref('');
const current = ref(null);
const messages = ref([]);
const hasMore = ref(false);
const draft = ref('');
const sending = ref(false);
const scroller = ref(null);
const users = ref([]);
const newDialog = ref(false);
const newMode = ref('direct');
const groupName = ref('');
const groupUsers = ref([]);
const others = computed(() => users.value.filter((u) => u.id !== me.value));
const shownRooms = computed(() => rooms.value.filter((r) => !filter.value || r.name?.toLowerCase().includes(filter.value.toLowerCase())));
const initials = (n) => (n || '?').split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
const nameOf = (id) => current.value?.members.find((m) => m.id === id)?.name ?? '';
const time = (d) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const when = (d) => {
  const x = new Date(d);
  return x.toDateString() === new Date().toDateString() ? time(d) : x.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
};
const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });

async function loadRooms() {
  try {
    rooms.value = (await api.get('/internal-chat/rooms')).data;
    if (current.value) current.value = rooms.value.find((r) => r.id === current.value.id) ?? current.value;
  } catch (e) {
    fail(e);
  } finally {
    loaded.value = true;
  }
}
const toBottom = () => nextTick(() => scroller.value && (scroller.value.scrollTop = scroller.value.scrollHeight));
async function openRoom(r) {
  current.value = r;
  messages.value = [];
  try {
    const { data } = await api.get(`/internal-chat/rooms/${r.id}/messages`);
    messages.value = data;
    hasMore.value = data.length === 60;
    toBottom();
    if (r.unread) {
      await api.post(`/internal-chat/rooms/${r.id}/read`);
      r.unread = 0;
    }
  } catch (e) {
    fail(e);
  }
}
async function loadOlder() {
  const { data } = await api.get(`/internal-chat/rooms/${current.value.id}/messages`, { params: { beforeId: messages.value[0]?.id } });
  messages.value = [...data, ...messages.value];
  hasMore.value = data.length === 60;
}
async function send() {
  const body = draft.value.trim();
  if (!body || !current.value) return;
  sending.value = true;
  try {
    const { data } = await api.post(`/internal-chat/rooms/${current.value.id}/messages`, { body });
    if (!messages.value.some((m) => m.id === data.id)) messages.value.push(data);
    draft.value = '';
    toBottom();
    loadRooms();
  } catch (e) {
    fail(e);
  } finally {
    sending.value = false;
  }
}
async function startDirect(u) {
  try {
    const { data } = await api.post('/internal-chat/direct', { userId: u.id });
    newDialog.value = false;
    await loadRooms();
    const r = rooms.value.find((x) => x.id === data.id) ?? { id: data.id, name: u.name, isGroup: false, members: [], unread: 0 };
    openRoom(r);
  } catch (e) {
    fail(e);
  }
}
async function createGroup() {
  try {
    const { data } = await api.post('/internal-chat/groups', { name: groupName.value, userIds: groupUsers.value });
    newDialog.value = false;
    groupName.value = '';
    groupUsers.value = [];
    await loadRooms();
    const r = rooms.value.find((x) => x.id === data.id);
    if (r) openRoom(r);
  } catch (e) {
    fail(e);
  }
}

const socket = getSocket();
const onMessage = async ({ roomId, message }) => {
  if (current.value?.id === roomId) {
    if (!messages.value.some((m) => m.id === message.id)) messages.value.push(message);
    toBottom();
    if (message.userId !== me.value) await api.post(`/internal-chat/rooms/${roomId}/read`).catch(() => {});
  }
  loadRooms();
};
onMounted(async () => {
  loadRooms();
  try {
    users.value = (await api.get('/users/directory')).data;
  } catch (e) {
    fail(e);
  }
  socket.on('internal:message', onMessage);
  socket.on('internal:room', loadRooms);
});
onBeforeUnmount(() => {
  socket.off('internal:message', onMessage);
  socket.off('internal:room', loadRooms);
});
</script>

<style scoped>
.chat-page { height: calc(100vh - 50px); }
.rooms { width: 320px; min-width: 280px; border-right: 1px solid rgba(0, 0, 0, 0.08); background: var(--wb-surface, #fff); }
.room-active { background: color-mix(in srgb, var(--q-primary) 10%, transparent); }
.online-dot { width: 10px; height: 10px; min-height: 10px; padding: 0; border: 2px solid #fff; top: auto; bottom: 0; right: 0; }
.messages-pane { background: var(--wb-chat-bg, #f4f2fa); }
.pane-head { height: 60px; background: var(--wb-surface, #fff); border-bottom: 1px solid rgba(0, 0, 0, 0.08); }
.bubble { max-width: 72%; border-radius: 14px; padding: 8px 12px; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06); }
.bubble.mine { background: color-mix(in srgb, var(--q-primary) 16%, #fff); border-bottom-right-radius: 4px; }
.bubble.theirs { background: #fff; border-bottom-left-radius: 4px; }
.body { white-space: pre-wrap; word-break: break-word; }
.time { opacity: 0.6; text-align: right; font-size: 11px; }
.composer { background: var(--wb-surface, #fff); border-top: 1px solid rgba(0, 0, 0, 0.08); }
.people { max-height: 50vh; overflow: auto; }
@media (max-width: 599px) {
  .rooms { width: 100%; }
  .messages-pane { display: none; }
  .rooms.gt-xs-only { display: none; }
  .rooms.gt-xs-only + .messages-pane { display: flex; }
}
</style>
