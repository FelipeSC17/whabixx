<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">API de mensagens</h2>
        <div class="wb-muted">Envie mensagens e cadastre contatos a partir de outros sistemas (loja virtual, ERP, planilhas, automações)</div>
      </div>
      <q-btn color="primary" unelevated icon="key" label="Nova chave" @click="createDialog = true" />
    </div>

    <q-banner v-if="newToken" class="bg-green-1 text-green-10 rounded-borders q-mb-md">
      <template #avatar><q-icon name="key" /></template>
      <div class="text-weight-bold">Copie a chave agora — ela não aparece de novo.</div>
      <div class="code-box q-mt-sm">{{ newToken }}</div>
      <template #action>
        <q-btn flat icon="content_copy" label="Copiar" @click="copy(newToken)" />
        <q-btn flat label="Já copiei" @click="newToken = ''" />
      </template>
    </q-banner>

    <q-card class="wb-card q-mb-md">
      <q-table :rows="tokens" :columns="columns" row-key="id" flat :loading="loading" no-data-label="Nenhuma chave criada">
        <template #body-cell-status="p">
          <q-td :props="p"><q-badge :color="p.row.revokedAt ? 'grey-6' : 'positive'" :label="p.row.revokedAt ? 'Revogada' : 'Ativa'" /></q-td>
        </template>
        <template #body-cell-actions="p">
          <q-td :props="p" class="text-right">
            <q-btn v-if="!p.row.revokedAt" flat dense no-caps color="negative" icon="block" label="Revogar" @click="revoke(p.row)" />
          </q-td>
        </template>
      </q-table>
    </q-card>

    <q-card class="wb-card">
      <q-card-section>
        <div class="text-subtitle1 text-weight-bold">Como usar</div>
        <div class="text-caption wb-muted q-mb-md">Endereço: <code>{{ base }}</code> · envie a chave no cabeçalho <code>Authorization: Bearer SUA_CHAVE</code></div>
        <div v-for="ex in examples" :key="ex.title" class="q-mb-md">
          <div class="row items-center">
            <div class="col text-weight-medium">{{ ex.title }}</div>
            <q-btn flat dense round size="sm" icon="content_copy" :aria-label="`Copiar exemplo: ${ex.title}`" @click="copy(ex.code)" />
          </div>
          <pre class="code-box q-my-xs">{{ ex.code }}</pre>
          <div class="text-caption wb-muted">{{ ex.note }}</div>
        </div>
      </q-card-section>
    </q-card>

    <q-dialog v-model="createDialog">
      <q-card class="wb-card" style="width: 420px; max-width: 95vw">
        <q-card-section class="text-h6">Nova chave da API</q-card-section>
        <q-card-section>
          <q-input v-model="name" outlined autofocus label="Para que é (ex.: Loja virtual)" />
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancelar" v-close-popup />
          <q-btn unelevated color="primary" label="Criar" :disable="!name.trim()" :loading="saving" @click="create" />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { copyToClipboard, useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { fmtDateTime } from '@/utils/dates';

const $q = useQuasar();
const tokens = ref([]);
const loading = ref(false);
const saving = ref(false);
const createDialog = ref(false);
const name = ref('');
const newToken = ref('');
const base = `${window.location.origin}/api/v1`;
const columns = [
  { name: 'name', label: 'Nome', field: 'name', align: 'left' },
  { name: 'prefix', label: 'Começa com', field: (r) => `${r.prefix}…`, align: 'left' },
  { name: 'createdAt', label: 'Criada em', field: 'createdAt', format: (v) => fmtDateTime(v), align: 'left' },
  { name: 'lastUsedAt', label: 'Último uso', field: 'lastUsedAt', format: (v) => (v ? fmtDateTime(v) : 'Nunca'), align: 'left' },
  { name: 'status', label: 'Situação', field: 'revokedAt', align: 'left' },
  { name: 'actions', label: '', field: 'id', align: 'right' },
];
const examples = [
  {
    title: 'Enviar mensagem de WhatsApp',
    code: `curl -X POST ${base}/messages \\\n  -H "Authorization: Bearer SUA_CHAVE" \\\n  -H "Content-Type: application/json" \\\n  -d '{"number": "11999990000", "body": "Seu pedido saiu para entrega!", "name": "Maria"}'`,
    note: 'Usa a conexão de WhatsApp padrão (ou informe "connectionId"). O contato é criado se ainda não existir.',
  },
  {
    title: 'Cadastrar ou atualizar contato com etiquetas',
    code: `curl -X POST ${base}/contacts \\\n  -H "Authorization: Bearer SUA_CHAVE" \\\n  -H "Content-Type: application/json" \\\n  -d '{"name": "João", "number": "21988887777", "tags": ["Cliente VIP"]}'`,
    note: 'Etiquetas que não existem são criadas.',
  },
  { title: 'Buscar contato pelo número', code: `curl ${base}/contacts?number=21988887777 \\\n  -H "Authorization: Bearer SUA_CHAVE"`, note: '' },
  { title: 'Listar conexões', code: `curl ${base}/connections -H "Authorization: Bearer SUA_CHAVE"`, note: 'Mostra o id e a situação de cada canal.' },
];

async function load() {
  loading.value = true;
  try {
    tokens.value = (await api.get('/api-tokens')).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loading.value = false;
  }
}
async function create() {
  saving.value = true;
  try {
    newToken.value = (await api.post('/api-tokens', { name: name.value.trim() })).data.token;
    createDialog.value = false;
    name.value = '';
    load();
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    saving.value = false;
  }
}
function revoke(t) {
  $q.dialog({ title: 'Revogar chave', message: `Revogar "${t.name}"? Os sistemas que usam esta chave param de funcionar na hora.`, cancel: true }).onOk(async () => {
    await api.delete(`/api-tokens/${t.id}`).catch((e) => $q.notify({ type: 'negative', message: errorMessage(e) }));
    load();
  });
}
async function copy(v) {
  await copyToClipboard(v);
  $q.notify({ type: 'positive', message: 'Copiado' });
}
onMounted(load);
</script>

<style scoped>
.code-box { font-family: ui-monospace, Consolas, monospace; font-size: 12px; background: #1e1f29; color: #e8e6ff; border-radius: 10px; padding: 12px; white-space: pre-wrap; word-break: break-all; }
</style>
