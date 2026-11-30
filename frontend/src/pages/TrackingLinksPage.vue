<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Links rastreáveis</h2>
        <div class="wb-muted">Descubra de onde vêm seus clientes: cada link conta os cliques e manda para o destino com as marcações de campanha (UTM)</div>
      </div>
      <q-btn color="primary" unelevated icon="add_link" label="Novo link" @click="openForm(null)" />
    </div>

    <q-card class="wb-card">
      <q-table :rows="rows" :columns="columns" row-key="id" flat :loading="loading" no-data-label="Nenhum link criado">
        <template #body-cell-url="p">
          <q-td :props="p">
            <span class="text-caption">{{ urlFor(p.row) }}</span>
            <q-btn flat dense round size="sm" icon="content_copy" aria-label="Copiar link" @click="copy(urlFor(p.row))" />
          </q-td>
        </template>
        <template #body-cell-actions="p">
          <q-td :props="p" class="text-right">
            <q-btn flat dense round icon="insights" aria-label="Ver cliques" @click="openStats(p.row)"><q-tooltip>Ver cliques</q-tooltip></q-btn>
            <q-btn flat dense round icon="edit" aria-label="Editar" @click="openForm(p.row)" />
            <q-btn flat dense round icon="delete" color="negative" aria-label="Excluir" @click="remove(p.row)" />
          </q-td>
        </template>
      </q-table>
    </q-card>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 560px; max-width: 95vw">
        <q-card-section class="text-h6">{{ form.id ? 'Editar link' : 'Novo link rastreável' }}</q-card-section>
        <q-card-section class="q-gutter-md">
          <q-input v-model="form.name" outlined label="Nome (ex.: Bio do Instagram)" @update:model-value="suggest" />
          <q-input v-model="form.destination" outlined label="Para onde o link leva" placeholder="https://seusite.com.br/cardapio" />
          <q-input v-model="form.slug" outlined label="Endereço curto" :prefix="`${base}/t/`" hint="Só letras minúsculas, números e hífen" />
          <div class="text-caption wb-muted">Marcações de campanha (opcional) — aparecem no Google Analytics do seu site</div>
          <div class="row q-col-gutter-sm">
            <q-input v-model="form.utmSource" outlined dense label="Origem (utm_source)" placeholder="instagram" class="col-12 col-sm-4" />
            <q-input v-model="form.utmMedium" outlined dense label="Mídia (utm_medium)" placeholder="bio" class="col-12 col-sm-4" />
            <q-input v-model="form.utmCampaign" outlined dense label="Campanha (utm_campaign)" placeholder="natal" class="col-12 col-sm-4" />
          </div>
          <q-banner v-if="error" dense class="bg-red-1 text-negative rounded-borders">{{ error }}</q-banner>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancelar" v-close-popup />
          <q-btn color="primary" unelevated label="Salvar" :loading="saving" @click="save" />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <q-dialog v-model="statsDialog">
      <q-card class="wb-card" style="width: 720px; max-width: 95vw">
        <q-card-section class="row items-center">
          <div class="col">
            <div class="text-h6">{{ stats?.link.name }}</div>
            <div class="text-caption wb-muted">{{ stats?.total ?? '…' }} cliques nos últimos 30 dias</div>
          </div>
          <q-btn flat round dense icon="close" v-close-popup aria-label="Fechar" />
        </q-card-section>
        <q-card-section v-if="stats" class="q-pt-none">
          <VizChart type="bar" :rows="stats.byDay" x="dia" :series="['total']" :labels="{ total: 'Cliques' }" :x-format="fmtDay" :height="200" />
          <div class="row q-col-gutter-md q-mt-sm">
            <div class="col-12 col-sm-7">
              <div class="text-subtitle2 q-mb-xs">De onde vieram</div>
              <q-markup-table flat dense>
                <tbody>
                  <tr v-for="r in stats.byReferer" :key="r.nome"><td>{{ r.nome }}</td><td class="text-right">{{ r.total }}</td></tr>
                  <tr v-if="!stats.byReferer.length"><td class="wb-muted">Sem cliques ainda</td></tr>
                </tbody>
              </q-markup-table>
            </div>
            <div class="col-12 col-sm-5">
              <div class="text-subtitle2 q-mb-xs">Aparelho</div>
              <q-markup-table flat dense>
                <tbody>
                  <tr v-for="r in stats.byDevice" :key="r.nome"><td class="text-capitalize">{{ r.nome }}</td><td class="text-right">{{ r.total }}</td></tr>
                </tbody>
              </q-markup-table>
            </div>
          </div>
        </q-card-section>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { copyToClipboard, useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import VizChart from '@/components/VizChart.vue';
import { fmtDay } from '@/utils/format';

const $q = useQuasar();
const rows = ref([]);
const loading = ref(false);
const dialog = ref(false);
const saving = ref(false);
const error = ref('');
const form = ref({});
const statsDialog = ref(false);
const stats = ref(null);
const base = `${window.location.origin}/api`;
const urlFor = (l) => `${base}/t/${l.slug}`;
const slugify = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const columns = [
  { name: 'name', label: 'Nome', field: 'name', align: 'left', sortable: true },
  { name: 'url', label: 'Link', field: 'slug', align: 'left' },
  { name: 'clicks7d', label: 'Cliques (7 dias)', field: 'clicks7d', align: 'right', sortable: true },
  { name: 'clicks', label: 'Total', field: 'clicks', align: 'right', sortable: true },
  { name: 'actions', label: '', field: 'id', align: 'right' },
];
let touched = false;

async function load() {
  loading.value = true;
  try {
    rows.value = (await api.get('/tracking-links')).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loading.value = false;
  }
}
function suggest(n) {
  if (!form.value.id && !touched) form.value.slug = slugify(n || '');
}
function openForm(l) {
  error.value = '';
  touched = !!l;
  form.value = l ? { ...l } : { name: '', destination: 'https://', slug: '', utmSource: '', utmMedium: '', utmCampaign: '' };
  dialog.value = true;
}
async function save() {
  saving.value = true;
  error.value = '';
  const f = form.value;
  const body = { name: f.name, destination: f.destination, slug: f.slug, utmSource: f.utmSource || null, utmMedium: f.utmMedium || null, utmCampaign: f.utmCampaign || null };
  try {
    if (f.id) await api.put(`/tracking-links/${f.id}`, body);
    else await api.post('/tracking-links', body);
    dialog.value = false;
    load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
async function openStats(l) {
  stats.value = null;
  statsDialog.value = true;
  try {
    stats.value = (await api.get(`/tracking-links/${l.id}/stats`, { params: { days: 30 } })).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  }
}
async function copy(v) {
  await copyToClipboard(v);
  $q.notify({ type: 'positive', message: 'Link copiado' });
}
function remove(l) {
  $q.dialog({ title: 'Excluir link', message: `Excluir "${l.name}" e os cliques registrados?`, cancel: true }).onOk(async () => {
    await api.delete(`/tracking-links/${l.id}`).catch((e) => $q.notify({ type: 'negative', message: errorMessage(e) }));
    load();
  });
}
onMounted(load);
</script>
