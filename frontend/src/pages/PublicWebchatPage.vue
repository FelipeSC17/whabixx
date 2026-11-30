<template>
  <div class="wc column no-wrap" :style="{ '--wc': cfg?.color || '#6d4df2' }">
    <header class="wc-head row items-center no-wrap">
      <div class="wc-avatar">{{ (cfg?.company || '?')[0] }}</div>
      <div class="col q-ml-sm">
        <div class="text-weight-bold ellipsis">{{ cfg?.title || 'Chat' }}</div>
        <div class="text-caption ellipsis wc-sub">{{ cfg?.subtitle || cfg?.company }}</div>
      </div>
    </header>

    <div v-if="notFound" class="col flex flex-center q-pa-lg text-center text-grey-7">Este chat não está disponível no momento.</div>

    <!-- Antes de começar -->
    <form v-else-if="cfg && !visitorId" class="col q-pa-md column justify-center" @submit.prevent="start">
      <div class="bubble theirs q-mb-md">{{ cfg.welcome }}</div>
      <label v-if="cfg.askName" class="wc-label">Seu nome<input v-model="intro.name" class="wc-input" autocomplete="name" required maxlength="80" /></label>
      <label v-if="cfg.askPhone" class="wc-label">Seu WhatsApp (com DDD)<input v-model="intro.phone" class="wc-input" type="tel" autocomplete="tel" maxlength="25" required /></label>
      <button class="wc-btn q-mt-sm" type="submit" :disabled="starting">{{ starting ? 'Abrindo…' : 'Iniciar conversa' }}</button>
      <div v-if="error" class="text-negative text-caption q-mt-sm">{{ error }}</div>
    </form>

    <!-- Conversa -->
    <template v-else-if="cfg">
      <div ref="scroller" class="col wc-msgs q-pa-md">
        <div class="bubble theirs">{{ cfg.welcome }}</div>
        <div v-for="m in messages" :key="m.id" class="row" :class="m.fromMe ? 'justify-start' : 'justify-end'">
          <div class="bubble" :class="m.fromMe ? 'theirs' : 'mine'">
            <div v-if="m.fromMe && m.senderName" class="wc-who">{{ m.senderName }}</div>
            {{ m.body }}
            <div class="wc-time">{{ time(m.createdAt) }}</div>
          </div>
        </div>
      </div>
      <form class="wc-compose row no-wrap items-end" @submit.prevent="send">
        <textarea v-model="draft" class="wc-input col" rows="1" placeholder="Escreva sua mensagem" maxlength="2000" aria-label="Mensagem" @keydown.enter.exact.prevent="send" />
        <button class="wc-send" type="submit" :disabled="!draft.trim() || sending" aria-label="Enviar">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M2 21l21-9L2 3v7l15 2-15 2z" /></svg>
        </button>
      </form>
      <div v-if="error" class="text-negative text-caption q-px-md q-pb-xs">{{ error }}</div>
    </template>
    <div class="wc-brand">Atendimento por <b>{{ brand.appName }}</b></div>
  </div>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { api, errorMessage } from '@/api';
import { useBranding } from '@/stores/branding';

const route = useRoute();
const brand = useBranding();
const key = String(route.params.key || '');
const storeKey = `whabixx.wc.${key}`;
const cfg = ref(null);
const notFound = ref(false);
const visitorId = ref(localStorage.getItem(storeKey) || '');
const intro = ref({ name: '', phone: '' });
const starting = ref(false);
const messages = ref([]);
const draft = ref('');
const sending = ref(false);
const error = ref('');
const scroller = ref(null);
const base = `/public/webchat/${encodeURIComponent(key)}`;
const time = (d) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const toBottom = () => nextTick(() => scroller.value && (scroller.value.scrollTop = scroller.value.scrollHeight));

async function start() {
  starting.value = true;
  error.value = '';
  try {
    const { data } = await api.post(`${base}/session`, { name: intro.value.name || undefined, phone: intro.value.phone || undefined });
    visitorId.value = data.visitorId;
    localStorage.setItem(storeKey, data.visitorId);
    poll();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    starting.value = false;
  }
}
async function poll() {
  if (!visitorId.value) return;
  try {
    const after = messages.value.at(-1)?.id ?? 0;
    const { data } = await api.get(`${base}/messages`, { params: { visitorId: visitorId.value, afterId: after } });
    if (data.length) {
      messages.value.push(...data.filter((m) => !messages.value.some((x) => x.id === m.id)));
      toBottom();
    }
  } catch (e) {
    // Sessão antiga apagada: começa de novo.
    if (e.response?.status === 404) {
      localStorage.removeItem(storeKey);
      visitorId.value = '';
      messages.value = [];
    }
  }
}
async function send() {
  const text = draft.value.trim();
  if (!text || !visitorId.value) return;
  sending.value = true;
  error.value = '';
  try {
    await api.post(`${base}/messages`, { visitorId: visitorId.value, text });
    draft.value = '';
    await poll();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    sending.value = false;
  }
}

let timer = null;
onMounted(async () => {
  brand.load();
  try {
    cfg.value = (await api.get(`${base}/config`)).data;
    // Sem perguntas: já abre a conversa direto.
    if (!visitorId.value && !cfg.value.askName && !cfg.value.askPhone) await start();
    await poll();
    toBottom();
  } catch {
    notFound.value = true;
  }
  timer = setInterval(poll, 3000);
});
onBeforeUnmount(() => clearInterval(timer));
</script>

<style scoped>
.wc { height: 100vh; background: #f5f4fa; font-size: 14px; color: #1d1b26; }
.wc-head { background: var(--wc); color: #fff; padding: 12px 14px; }
.wc-sub { opacity: 0.85; }
.wc-avatar { width: 36px; height: 36px; border-radius: 50%; background: rgba(255, 255, 255, 0.25); display: flex; align-items: center; justify-content: center; font-weight: 700; text-transform: uppercase; flex: none; }
.wc-msgs { overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
.bubble { max-width: 82%; padding: 8px 12px; border-radius: 14px; white-space: pre-wrap; word-break: break-word; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06); }
.bubble.theirs { background: #fff; border-bottom-left-radius: 4px; align-self: flex-start; }
.bubble.mine { background: var(--wc); color: #fff; border-bottom-right-radius: 4px; }
.wc-who { font-size: 11px; font-weight: 700; opacity: 0.7; }
.wc-time { font-size: 10px; opacity: 0.6; text-align: right; margin-top: 2px; }
.wc-compose { gap: 8px; padding: 10px; background: #fff; border-top: 1px solid #e7e5ef; }
.wc-label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; font-weight: 600; margin-bottom: 10px; }
.wc-input { border: 1px solid #d9d5e6; border-radius: 10px; padding: 9px 11px; font: inherit; resize: none; outline: none; background: #fff; color: inherit; }
.wc-input:focus { border-color: var(--wc); box-shadow: 0 0 0 2px color-mix(in srgb, var(--wc) 25%, transparent); }
.wc-btn { background: var(--wc); color: #fff; border: 0; border-radius: 10px; padding: 11px; font: inherit; font-weight: 700; cursor: pointer; }
.wc-btn:disabled, .wc-send:disabled { opacity: 0.55; cursor: default; }
.wc-send { width: 40px; height: 40px; border-radius: 50%; border: 0; background: var(--wc); color: #fff; display: flex; align-items: center; justify-content: center; cursor: pointer; flex: none; }
.wc-btn:focus-visible, .wc-send:focus-visible { outline: 2px solid #1d1b26; outline-offset: 2px; }
.wc-brand { text-align: center; font-size: 11px; color: #8a86a0; padding: 4px 0 6px; background: #fff; }
</style>
