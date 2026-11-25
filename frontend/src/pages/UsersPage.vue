<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Usuários</h2>
        <div class="wb-muted">Quem acessa o Whabixx na sua empresa</div>
      </div>
      <q-btn color="primary" unelevated icon="person_add" label="Novo usuário" @click="openForm()" />
    </div>

    <q-card class="wb-card">
      <q-table :rows="rows" :columns="columns" row-key="id" flat :loading="loading" :filter="filter"
        no-data-label="Nenhum usuário" :pagination="{ rowsPerPage: 20 }">
        <template #top-right>
          <q-input v-model="filter" dense outlined placeholder="Buscar" clearable>
            <template #prepend><q-icon name="search" /></template>
          </q-input>
        </template>
        <template #body-cell-role="p">
          <q-td :props="p"><q-badge :color="roleColor[p.value]" :label="roleNames[p.value]" /></q-td>
        </template>
        <template #body-cell-isActive="p">
          <q-td :props="p">
            <q-chip dense :color="p.value ? 'green-1' : 'grey-3'" :text-color="p.value ? 'positive' : 'grey-8'"
              :label="p.value ? 'Ativo' : 'Inativo'" />
          </q-td>
        </template>
        <template #body-cell-actions="p">
          <q-td :props="p" class="text-right">
            <q-btn flat round dense icon="edit" aria-label="Editar" @click="openForm(p.row)" />
            <q-btn flat round dense icon="delete" color="negative" aria-label="Remover"
              :disable="p.row.id === auth.user?.id" @click="remove(p.row)" />
          </q-td>
        </template>
      </q-table>
    </q-card>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 460px; max-width: 95vw">
        <q-card-section class="text-h6">{{ form.id ? 'Editar usuário' : 'Novo usuário' }}</q-card-section>
        <q-form @submit="save">
          <q-card-section class="q-gutter-md">
            <q-input v-model="form.name" label="Nome" outlined :rules="[(v) => (v && v.trim().length >= 2) || 'Mínimo 2 caracteres']" />
            <q-input v-model="form.email" type="email" label="E-mail" outlined :rules="[(v) => !!v || 'Informe o e-mail']" />
            <q-input v-model="form.password" type="password" outlined autocomplete="new-password"
              :label="form.id ? 'Nova senha (deixe vazio para manter)' : 'Senha'"
              :rules="[(v) => (form.id && !v) || (v && v.length >= 8) || 'Mínimo 8 caracteres']" />
            <q-select v-model="form.role" :options="roleOptions" emit-value map-options label="Perfil" outlined
              :disable="form.id === auth.user?.id" />
            <q-toggle v-if="form.id" v-model="form.isActive" label="Usuário ativo" :disable="form.id === auth.user?.id" />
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
import { computed, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { useAuth } from '@/stores/auth';

const $q = useQuasar();
const auth = useAuth();
const rows = ref([]);
const loading = ref(false);
const saving = ref(false);
const filter = ref('');
const dialog = ref(false);
const form = ref({});

const roleNames = { SUPER: 'Super admin', ADMIN: 'Administrador', SUPERVISOR: 'Supervisor', AGENT: 'Atendente' };
const roleColor = { SUPER: 'deep-purple', ADMIN: 'primary', SUPERVISOR: 'teal', AGENT: 'blue-grey' };
const roleOptions = computed(() =>
  ['ADMIN', 'SUPERVISOR', 'AGENT', ...(auth.isSuper ? ['SUPER'] : [])].map((v) => ({ value: v, label: roleNames[v] })),
);
const columns = [
  { name: 'name', label: 'Nome', field: 'name', align: 'left', sortable: true },
  { name: 'email', label: 'E-mail', field: 'email', align: 'left', sortable: true },
  { name: 'role', label: 'Perfil', field: 'role', align: 'left', sortable: true },
  { name: 'isActive', label: 'Situação', field: 'isActive', align: 'left' },
  { name: 'actions', label: '', field: 'id', align: 'right' },
];

async function load() {
  loading.value = true;
  try {
    rows.value = (await api.get('/users')).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loading.value = false;
  }
}

function openForm(u) {
  form.value = u
    ? { id: u.id, name: u.name, email: u.email, role: u.role, isActive: u.isActive, password: '' }
    : { name: '', email: '', password: '', role: 'AGENT' };
  dialog.value = true;
}

async function save() {
  saving.value = true;
  try {
    const { id, password, ...data } = form.value;
    if (password) data.password = password;
    if (id) await api.put(`/users/${id}`, data);
    else await api.post('/users', data);
    dialog.value = false;
    $q.notify({ type: 'positive', message: 'Usuário salvo' });
    load();
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    saving.value = false;
  }
}

function remove(u) {
  $q.dialog({ title: 'Remover usuário', message: `Remover ${u.name}? Esta ação não pode ser desfeita.`, cancel: true, persistent: true })
    .onOk(async () => {
      try {
        await api.delete(`/users/${u.id}`);
        $q.notify({ type: 'positive', message: 'Usuário removido' });
        load();
      } catch (e) {
        $q.notify({ type: 'negative', message: errorMessage(e) });
      }
    });
}

onMounted(load);
</script>
