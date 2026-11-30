<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Administradores da plataforma</h2>
        <div class="wb-muted">Quem pode entrar no Painel SaaS e mexer em todas as empresas. Dê esse acesso só a quem precisa.</div>
      </div>
      <q-btn color="primary" unelevated icon="person_add" label="Novo administrador" @click="openForm" />
    </div>
    <q-card class="wb-card">
      <q-list separator>
        <q-item v-for="a in rows" :key="a.id">
          <q-item-section avatar><q-avatar color="primary" text-color="white">{{ a.name[0] }}</q-avatar></q-item-section>
          <q-item-section>
            <q-item-label class="text-weight-medium">{{ a.name }} <span v-if="a.id === auth.user?.id" class="text-caption wb-muted">(você)</span></q-item-label>
            <q-item-label caption>{{ a.email }} · desde {{ new Date(a.createdAt).toLocaleDateString('pt-BR') }}</q-item-label>
          </q-item-section>
          <q-item-section side>
            <q-toggle :model-value="a.isActive" :disable="a.id === auth.user?.id" :label="a.isActive ? 'Ativo' : 'Desativado'" @update:model-value="(v) => toggle(a, v)" />
          </q-item-section>
        </q-item>
      </q-list>
    </q-card>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 440px; max-width: 95vw">
        <q-card-section class="text-h6">Novo administrador</q-card-section>
        <q-card-section class="q-gutter-md">
          <q-input v-model="form.name" outlined label="Nome" />
          <q-input v-model="form.email" outlined type="email" label="E-mail" autocomplete="off" />
          <q-input v-model="form.password" outlined type="password" label="Senha inicial" autocomplete="new-password" hint="Mínimo 10 caracteres. Peça para a pessoa trocar no primeiro acesso." />
          <q-banner v-if="error" dense class="bg-red-1 text-negative rounded-borders">{{ error }}</q-banner>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancelar" v-close-popup />
          <q-btn color="primary" unelevated label="Criar" :loading="saving" :disable="!form.name || !form.email || (form.password || '').length < 10" @click="save" />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { useAuth } from '@/stores/auth';

const $q = useQuasar();
const auth = useAuth();
const rows = ref([]);
const dialog = ref(false);
const saving = ref(false);
const error = ref('');
const form = ref({});
const load = async () => {
  try {
    rows.value = (await api.get('/saas/admins')).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  }
};
function openForm() {
  error.value = '';
  form.value = { name: '', email: '', password: '' };
  dialog.value = true;
}
async function save() {
  saving.value = true;
  error.value = '';
  try {
    await api.post('/saas/admins', form.value);
    dialog.value = false;
    load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
function toggle(a, isActive) {
  const run = async () => {
    try {
      Object.assign(a, (await api.put(`/saas/admins/${a.id}`, { isActive })).data);
    } catch (e) {
      $q.notify({ type: 'negative', message: errorMessage(e) });
    }
  };
  if (isActive) return run();
  $q.dialog({ title: 'Desativar administrador', message: `${a.name} perde o acesso ao Painel SaaS na hora.`, cancel: true }).onOk(run);
}
onMounted(load);
</script>
