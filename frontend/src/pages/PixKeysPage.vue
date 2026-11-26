<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Chaves Pix</h2>
        <div class="wb-muted">O atendente envia uma destas chaves pelo botão Pix no chat. Com valor, o cliente recebe também o Pix copia e cola.</div>
      </div>
      <q-btn color="primary" unelevated icon="add" label="Nova chave" @click="openForm(null)" />
    </div>
    <q-card class="wb-card">
      <q-table :rows="rows" :columns="columns" row-key="id" flat :loading="loading" no-data-label="Nenhuma chave cadastrada">
        <template #body-cell-actions="p">
          <q-td :props="p" class="text-right">
            <q-btn flat round dense icon="edit" aria-label="Editar" @click="openForm(p.row)" />
            <q-btn flat round dense icon="delete" color="negative" aria-label="Excluir" @click="remove(p.row)" />
          </q-td>
        </template>
      </q-table>
    </q-card>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 480px; max-width: 95vw">
        <q-card-section class="text-h6">{{ form.id ? 'Editar chave' : 'Nova chave Pix' }}</q-card-section>
        <q-card-section class="q-gutter-md">
          <q-input v-model="form.label" outlined label="Nome (ex.: Conta principal)" />
          <q-input v-model="form.key" outlined label="Chave Pix" hint="CPF, CNPJ, e-mail, telefone (+55...) ou chave aleatória" />
          <q-input v-model="form.holderName" outlined label="Nome do favorecido" hint="Como aparece no banco" />
          <q-input v-model="form.city" outlined label="Cidade" />
          <q-banner v-if="error" dense class="bg-red-1 text-negative rounded-borders">{{ error }}</q-banner>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancelar" v-close-popup />
          <q-btn color="primary" unelevated label="Salvar" :loading="saving" @click="save" />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';

const $q = useQuasar();
const rows = ref([]);
const loading = ref(false);
const dialog = ref(false);
const saving = ref(false);
const error = ref('');
const form = ref({});
const columns = [
  { name: 'label', label: 'Nome', field: 'label', align: 'left', sortable: true },
  { name: 'key', label: 'Chave', field: 'key', align: 'left' },
  { name: 'holderName', label: 'Favorecido', field: 'holderName', align: 'left' },
  { name: 'city', label: 'Cidade', field: 'city', align: 'left' },
  { name: 'actions', label: '', field: 'id', align: 'right' },
];
async function load() {
  loading.value = true;
  try {
    rows.value = (await api.get('/pix-keys')).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loading.value = false;
  }
}
function openForm(k) {
  error.value = '';
  form.value = k ? { ...k } : { label: '', key: '', holderName: '', city: '' };
  dialog.value = true;
}
async function save() {
  saving.value = true;
  error.value = '';
  const { id, label, key, holderName, city } = form.value;
  try {
    if (id) await api.put(`/pix-keys/${id}`, { label, key, holderName, city });
    else await api.post('/pix-keys', { label, key, holderName, city });
    dialog.value = false;
    load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
function remove(k) {
  $q.dialog({ title: 'Excluir chave', message: `Excluir "${k.label}"?`, cancel: true }).onOk(async () => {
    await api.delete(`/pix-keys/${k.id}`).catch((e) => $q.notify({ type: 'negative', message: errorMessage(e) }));
    load();
  });
}
onMounted(load);
</script>
