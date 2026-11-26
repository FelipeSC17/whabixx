<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Planos</h2>
        <div class="wb-muted">O que cada cliente pode usar e quanto paga</div>
      </div>
      <q-btn color="primary" unelevated icon="add" label="Novo plano" @click="openForm()" />
    </div>

    <q-card class="wb-card">
      <q-table :rows="rows" :columns="columns" row-key="id" flat :loading="loading" no-data-label="Nenhum plano">
        <template #body-cell-flags="p">
          <q-td :props="p">
            <q-badge v-if="p.row.isPublic" color="info" label="Público" class="q-mr-xs" />
            <q-badge :color="p.row.isActive ? 'positive' : 'grey-6'" :label="p.row.isActive ? 'Ativo' : 'Inativo'" />
          </q-td>
        </template>
        <template #body-cell-actions="p">
          <q-td :props="p" class="text-right">
            <q-btn flat round dense icon="edit" aria-label="Editar" @click="openForm(p.row)" />
          </q-td>
        </template>
      </q-table>
    </q-card>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 440px; max-width: 95vw">
        <q-card-section class="text-h6">{{ form.id ? 'Editar plano' : 'Novo plano' }}</q-card-section>
        <q-form @submit="save">
          <q-card-section class="q-gutter-md">
            <q-input v-model="form.name" label="Nome" outlined :rules="[(v) => (v && v.trim().length >= 2) || 'Mínimo 2 caracteres']" />
            <div class="row q-col-gutter-sm">
              <q-input v-model.number="form.maxUsers" type="number" min="1" label="Usuários" outlined class="col-6" />
              <q-input v-model.number="form.maxConnections" type="number" min="0" label="Conexões" outlined class="col-6" />
            </div>
            <div class="row q-col-gutter-sm">
              <q-input v-model.number="form.price" type="number" min="0" step="0.01" label="Preço mensal (R$)" outlined class="col-6" />
              <q-input v-model.number="form.trialDays" type="number" min="0" max="90" label="Dias grátis (teste)" outlined class="col-6" />
            </div>
            <q-input v-model="form.description" label="Descrição (aparece na escolha de plano)" outlined />
            <q-toggle v-model="form.isPublic" label="Disponível no cadastro (público)" />
            <q-toggle v-model="form.isActive" label="Plano ativo" />
          </q-card-section>
          <q-card-actions align="right">
            <q-btn flat label="Cancelar" v-close-popup />
            <q-btn type="submit" color="primary" unelevated label="Salvar" :loading="saving" />
          </q-card-actions>
        </q-form>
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
const saving = ref(false);
const dialog = ref(false);
const form = ref({});

const brl = (cents) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const columns = [
  { name: 'name', label: 'Plano', field: 'name', align: 'left', sortable: true },
  { name: 'maxUsers', label: 'Usuários', field: 'maxUsers', align: 'left' },
  { name: 'maxConnections', label: 'Conexões', field: 'maxConnections', align: 'left' },
  { name: 'price', label: 'Preço/mês', field: 'priceCents', format: brl, align: 'left', sortable: true },
  { name: 'flags', label: 'Situação', field: 'isActive', align: 'left' },
  { name: 'actions', label: '', field: 'id', align: 'right' },
];

async function load() {
  loading.value = true;
  try {
    rows.value = (await api.get('/plans')).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loading.value = false;
  }
}

function openForm(p) {
  form.value = p
    ? { ...p, price: p.priceCents / 100 }
    : { name: '', maxUsers: 3, maxConnections: 1, price: 0, trialDays: 7, description: '', isPublic: false, isActive: true };
  dialog.value = true;
}

async function save() {
  saving.value = true;
  try {
    const { id, name, maxUsers, maxConnections, price, trialDays, description, isPublic, isActive } = form.value;
    const payload = { name, maxUsers, maxConnections, priceCents: Math.round((price || 0) * 100), trialDays: Number(trialDays) || 0, description: description || null, isPublic, isActive };
    if (id) await api.put(`/plans/${id}`, payload);
    else await api.post('/plans', payload);
    dialog.value = false;
    $q.notify({ type: 'positive', message: 'Plano salvo' });
    load();
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>
