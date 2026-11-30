<template>
  <q-page padding>
    <div class="row items-center q-mb-md q-col-gutter-sm">
      <div class="col-12 col-md">
        <h2 class="wb-page-title">Leads</h2>
        <div class="wb-muted">Quem preencheu seus formulários</div>
      </div>
      <div class="col-auto">
        <q-select v-model="formId" :options="formOptions" emit-value map-options outlined dense label="Formulário" style="min-width: 220px" @update:model-value="load" />
      </div>
      <div class="col-auto"><q-btn outline color="primary" icon="download" label="Planilha" :disable="!rows.length" @click="exportCsv" /></div>
    </div>
    <q-card class="wb-card">
      <q-table :rows="tableRows" :columns="columns" row-key="id" flat :loading="loading" no-data-label="Nenhum lead ainda" :pagination="{ rowsPerPage: 25 }">
        <template #body-cell-contact="p">
          <q-td :props="p">
            <q-btn v-if="p.row.contactId" flat dense no-caps color="primary" icon="forum" label="Conversar" @click="startChat(p.row)" />
          </q-td>
        </template>
      </q-table>
    </q-card>
  </q-page>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { downloadCsv } from '@/utils/format';
import { fmtDateTime } from '@/utils/dates';

const $q = useQuasar();
const route = useRoute();
const router = useRouter();
const forms = ref([]);
const formId = ref(route.query.formId ? Number(route.query.formId) : null);
const rows = ref([]);
const loading = ref(false);
const formOptions = computed(() => [{ value: null, label: 'Todos' }, ...forms.value.map((f) => ({ value: f.id, label: f.title }))]);
/** Colunas: os campos do formulário escolhido (ou de todos). */
const fieldCols = computed(() => {
  const list = formId.value ? forms.value.filter((f) => f.id === formId.value) : forms.value;
  const seen = new Map();
  for (const f of list) for (const fd of f.fields) if (!seen.has(fd.key)) seen.set(fd.key, fd.label);
  return [...seen.entries()].map(([key, label]) => ({ key, label }));
});
const columns = computed(() => [
  { name: 'createdAt', label: 'Recebido em', field: 'createdAt', format: (v) => fmtDateTime(v), align: 'left', sortable: true },
  ...(formId.value ? [] : [{ name: 'form', label: 'Formulário', field: (r) => r.form.title, align: 'left' }]),
  ...fieldCols.value.map((c) => ({ name: `f_${c.key}`, label: c.label, field: (r) => r.data?.[c.key] ?? '', align: 'left' })),
  { name: 'source', label: 'Origem', field: 'source', align: 'left' },
  { name: 'contact', label: '', field: 'contactId', align: 'right' },
]);
const tableRows = computed(() => rows.value);

async function load() {
  loading.value = true;
  try {
    rows.value = (await api.get('/leads', { params: { formId: formId.value || undefined } })).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loading.value = false;
  }
}
function exportCsv() {
  const cols = [
    { key: 'createdAt', label: 'Recebido em', type: 'datetime' },
    ...(formId.value ? [] : [{ key: 'form', label: 'Formulário' }]),
    ...fieldCols.value,
    { key: 'source', label: 'Origem' },
  ];
  const data = rows.value.map((r) => ({ createdAt: r.createdAt, form: r.form.title, source: r.source, ...r.data }));
  downloadCsv(`leads-${new Date().toISOString().slice(0, 10)}.csv`, cols, data);
}
async function startChat(l) {
  try {
    const { data } = await api.post(`/contacts/${l.contactId}/start`, {});
    router.push({ path: '/atendimento', query: { t: data.id } });
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  }
}
onMounted(async () => {
  try {
    forms.value = (await api.get('/lead-forms')).data;
  } catch {
    /* sem formulários */
  }
  load();
});
</script>
