<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Links de WhatsApp</h2>
        <div class="wb-muted">Links curtos que abrem uma conversa com mensagem pronta. Use em redes sociais, site, cardápio e QR code impresso.</div>
      </div>
      <q-btn color="primary" unelevated icon="add_link" label="Novo link" @click="openForm(null)" />
    </div>

    <div v-if="loaded && !links.length" class="text-center q-pa-xl wb-muted">Nenhum link criado ainda.</div>
    <div class="row q-col-gutter-md">
      <div v-for="l in links" :key="l.id" class="col-12 col-md-6">
        <q-card class="wb-card full-height">
          <q-card-section class="row no-wrap q-col-gutter-md">
            <div class="col-auto"><QrCode :value="urlFor(l)" :size="96" :alt="`QR code do link ${l.title}`" /></div>
            <div class="col">
              <div class="text-subtitle1 text-weight-bold ellipsis">{{ l.title }}</div>
              <div class="text-caption wb-muted">+{{ l.number }} · {{ l.clicks }} {{ l.clicks === 1 ? 'clique' : 'cliques' }}</div>
              <div v-if="l.message" class="text-caption ellipsis-2-lines q-mt-xs">“{{ l.message }}”</div>
              <div class="link-box row items-center no-wrap q-mt-sm">
                <div class="col ellipsis text-caption">{{ urlFor(l) }}</div>
                <q-btn flat dense round size="sm" icon="content_copy" aria-label="Copiar link" @click="copy(l)" />
              </div>
            </div>
          </q-card-section>
          <q-card-actions align="right">
            <q-btn flat dense no-caps icon="download" label="Baixar QR" @click="downloadQr(l)" />
            <q-btn flat dense no-caps icon="edit" label="Editar" @click="openForm(l)" />
            <q-btn flat dense no-caps icon="delete" color="negative" label="Excluir" @click="remove(l)" />
          </q-card-actions>
        </q-card>
      </div>
    </div>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 520px; max-width: 95vw">
        <q-card-section class="text-h6">{{ form.id ? 'Editar link' : 'Novo link de WhatsApp' }}</q-card-section>
        <q-card-section class="q-gutter-md">
          <q-input v-model="form.title" outlined label="Nome (só para você)" @update:model-value="suggestSlug" />
          <q-input v-model="form.number" outlined label="WhatsApp que vai receber (com DDD)" mask="(##) #####-####" unmasked-value />
          <q-input v-model="form.message" type="textarea" autogrow outlined label="Mensagem que o cliente já recebe escrita" />
          <q-input v-model="form.slug" outlined label="Endereço" :prefix="`${base}/l/`" hint="Só letras minúsculas, números e hífen" />
          <q-banner v-if="error" dense class="bg-red-1 text-negative rounded-borders">{{ error }}</q-banner>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancelar" v-close-popup />
          <q-btn color="primary" unelevated label="Salvar" :loading="saving" :disable="!form.title || !form.number || !form.slug" @click="save" />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { copyToClipboard, useQuasar } from 'quasar';
import QRCode from 'qrcode';
import { api, errorMessage } from '@/api';
import QrCode from '@/components/QrCode.vue';

const $q = useQuasar();
const links = ref([]);
const loaded = ref(false);
const dialog = ref(false);
const saving = ref(false);
const error = ref('');
const form = ref({});
// O link curto é atendido pela API (/api/l/...), que conta o clique e redireciona para o WhatsApp.
const base = `${window.location.origin}/api`;
const urlFor = (l) => `${base}/l/${l.slug}`;
const slugify = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
let touched = false;
const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });

async function load() {
  try {
    links.value = (await api.get('/wa-links')).data;
  } catch (e) {
    fail(e);
  } finally {
    loaded.value = true;
  }
}
function suggestSlug(t) {
  if (!form.value.id && !touched) form.value.slug = slugify(t || '');
}
function openForm(l) {
  error.value = '';
  touched = !!l;
  form.value = l ? { ...l, number: l.number.replace(/^55/, '') } : { title: '', number: '', message: '', slug: '' };
  dialog.value = true;
}
async function save() {
  saving.value = true;
  error.value = '';
  const f = form.value;
  const body = { title: f.title, number: f.number, message: f.message || null, slug: f.slug };
  try {
    if (f.id) await api.put(`/wa-links/${f.id}`, body);
    else await api.post('/wa-links', body);
    dialog.value = false;
    load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
async function copy(l) {
  await copyToClipboard(urlFor(l));
  $q.notify({ type: 'positive', message: 'Link copiado' });
}
async function downloadQr(l) {
  const a = document.createElement('a');
  a.href = await QRCode.toDataURL(urlFor(l), { width: 1024, margin: 2 });
  a.download = `qr-${l.slug}.png`;
  a.click();
}
function remove(l) {
  $q.dialog({ title: 'Excluir link', message: `Excluir "${l.title}"? Quem tiver o link ou QR impresso não vai mais conseguir usar.`, cancel: true }).onOk(async () => {
    try {
      await api.delete(`/wa-links/${l.id}`);
      load();
    } catch (e) {
      fail(e);
    }
  });
}
onMounted(load);
</script>

<style scoped>
.link-box { background: #f4f1ff; border-radius: 8px; padding: 2px 4px 2px 10px; }
</style>
