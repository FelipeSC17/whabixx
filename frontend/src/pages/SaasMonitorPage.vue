<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Saúde do sistema</h2>
        <div class="wb-muted">Situação dos serviços da plataforma agora. Atualiza sozinho a cada 30 segundos.</div>
      </div>
      <q-btn flat color="primary" icon="refresh" label="Atualizar" :loading="loading" @click="load" />
    </div>

    <template v-if="m">
      <q-banner rounded class="q-mb-md" :class="m.ok ? 'bg-green-1 text-green-10' : 'bg-red-1 text-negative'">
        <template #avatar><q-icon :name="m.ok ? 'check_circle' : 'error'" /></template>
        {{ m.ok ? 'Tudo funcionando.' : 'Há serviços com problema — veja abaixo.' }}
      </q-banner>

      <div class="row q-col-gutter-md q-mb-md">
        <div class="col-12 col-md-4">
          <q-card class="wb-card full-height"><q-card-section>
            <div class="row items-center no-wrap"><q-icon name="storage" size="22px" class="q-mr-sm" /><div class="text-subtitle1 text-weight-bold col">Banco de dados</div>
              <q-badge :color="m.database.ok ? 'positive' : 'negative'" :label="m.database.ok ? 'Online' : 'Fora do ar'" /></div>
            <div class="text-caption wb-muted q-mt-xs">Resposta em {{ m.database.ms }} ms</div>
          </q-card-section></q-card>
        </div>
        <div class="col-12 col-md-4">
          <q-card class="wb-card full-height"><q-card-section>
            <div class="row items-center no-wrap"><q-icon name="schedule" size="22px" class="q-mr-sm" /><div class="text-subtitle1 text-weight-bold col">Agendador</div>
              <q-badge :color="m.scheduler.ok ? 'positive' : 'warning'" :label="m.scheduler.ok ? 'Rodando' : 'Parado'" /></div>
            <div class="text-caption wb-muted q-mt-xs">Campanhas, lembretes, faturas e Telegram. Última rodada: {{ m.scheduler.lastRun ? fmtDateTime(m.scheduler.lastRun) : 'nenhuma ainda' }}</div>
            <div v-if="m.scheduler.lastError" class="text-caption text-negative">{{ m.scheduler.lastError }}</div>
          </q-card-section></q-card>
        </div>
        <div class="col-12 col-md-4">
          <q-card class="wb-card full-height"><q-card-section>
            <div class="row items-center no-wrap"><q-icon name="dns" size="22px" class="q-mr-sm" /><div class="text-subtitle1 text-weight-bold col">Aplicação</div></div>
            <div class="text-caption wb-muted q-mt-xs">No ar há {{ uptime }} · Node {{ m.app.node }} · {{ m.app.memoryMb }} MB de memória</div>
          </q-card-section></q-card>
        </div>
      </div>

      <q-card class="wb-card q-mb-md">
        <q-card-section class="text-subtitle1 text-weight-bold">Motores de WhatsApp</q-card-section>
        <q-list separator>
          <q-item v-for="e in m.engines" :key="e.name">
            <q-item-section avatar><q-icon name="settings_input_component" /></q-item-section>
            <q-item-section>{{ e.name === 'WUZAPI' ? 'WuzAPI' : 'Evolution API' }}</q-item-section>
            <q-item-section side>
              <q-badge v-if="!e.configured" outline color="grey-7" label="Não configurado" />
              <q-badge v-else :color="e.online ? 'positive' : 'negative'" :label="e.online ? `Online · ${e.ms} ms` : 'Sem resposta'" />
            </q-item-section>
          </q-item>
        </q-list>
      </q-card>

      <div class="row q-col-gutter-md">
        <div v-for="k in kpis" :key="k.label" class="col-6 col-md-3">
          <q-card class="wb-card"><q-card-section>
            <div class="text-caption wb-muted">{{ k.label }}</div>
            <div class="text-h5 text-weight-bold">{{ k.value }}</div>
            <div v-if="k.hint" class="text-caption wb-muted">{{ k.hint }}</div>
          </q-card-section></q-card>
        </div>
      </div>

      <q-card class="wb-card q-mt-md">
        <q-card-section class="text-subtitle1 text-weight-bold">Conexões por canal</q-card-section>
        <q-markup-table flat dense>
          <thead><tr><th class="text-left">Canal</th><th class="text-left">Situação</th><th class="text-right">Quantidade</th></tr></thead>
          <tbody>
            <tr v-for="c in m.counts.connections" :key="c.provider + c.status"><td>{{ channelName[c.provider] ?? c.provider }}</td><td>{{ statusName[c.status] ?? c.status }}</td><td class="text-right">{{ c.total }}</td></tr>
            <tr v-if="!m.counts.connections.length"><td colspan="3" class="wb-muted">Nenhuma conexão</td></tr>
          </tbody>
        </q-markup-table>
      </q-card>
    </template>
  </q-page>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { fmtDateTime } from '@/utils/dates';

const $q = useQuasar();
const m = ref(null);
const loading = ref(false);
const channelName = { WUZAPI: 'WhatsApp (WuzAPI)', EVOLUTION: 'WhatsApp (Evolution)', WHATSAPP_CLOUD: 'WhatsApp Oficial', INSTAGRAM: 'Instagram', MESSENGER: 'Messenger', TELEGRAM: 'Telegram', WEBCHAT: 'Chat do site' };
const statusName = { CONNECTED: 'Conectado', DISCONNECTED: 'Desconectado', QRCODE: 'Aguardando QR', CONNECTING: 'Conectando' };
const uptime = computed(() => {
  const s = m.value?.app.uptimeSec ?? 0;
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const min = Math.floor((s % 3600) / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h ${min} min` : `${min} min`;
});
const kpis = computed(() => {
  const c = m.value.counts;
  return [
    { label: 'Empresas ativas', value: c.tenants.ACTIVE ?? 0, hint: `${c.tenants.BLOCKED ?? 0} bloqueadas · ${c.tenants.INACTIVE ?? 0} inativas` },
    { label: 'Usuários ativos', value: c.activeUsers },
    { label: 'Atendimentos abertos', value: c.openTickets },
    { label: 'Mensagens (24 h)', value: c.messages24h.toLocaleString('pt-BR') },
  ];
});
async function load() {
  loading.value = true;
  try {
    m.value = (await api.get('/saas/monitor')).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loading.value = false;
  }
}
let timer = null;
onMounted(() => {
  load();
  timer = setInterval(load, 30_000);
});
onBeforeUnmount(() => clearInterval(timer));
</script>
