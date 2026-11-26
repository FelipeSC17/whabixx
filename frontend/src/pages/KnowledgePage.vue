<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Base de conhecimento</h2>
        <div class="wb-muted">Informações da empresa que a IA usa para sugerir respostas (preços, horários, políticas…)</div>
      </div>
      <q-btn v-if="canEdit" color="primary" unelevated icon="add" label="Novo artigo" @click="openForm()" />
    </div>

    <q-card v-if="auth.can('ADMIN')" class="wb-card q-mb-md">
      <q-card-section class="row items-center no-wrap">
        <q-icon name="auto_awesome" size="28px" color="primary" />
        <div class="col q-ml-md">
          <div class="text-weight-bold">Sugestão de resposta com IA</div>
          <div class="text-caption wb-muted">
            Mostra o botão "Sugerir resposta" no chat. O atendente revisa antes de enviar.
            <span v-if="!aiReady" class="text-orange-9">A IA ainda precisa ser configurada pelo administrador da plataforma.</span>
          </div>
        </div>
        <q-toggle v-model="aiEnabled" color="primary" @update:model-value="saveAi" />
      </q-card-section>
    </q-card>

    <div v-if="!loading && !rows.length" class="text-center q-pa-xl wb-muted">Nenhum artigo. Comece pelo básico: horário, endereço, formas de pagamento.</div>
    <div class="row q-col-gutter-md">
      <div v-for="a in rows" :key="a.id" class="col-12 col-md-6">
        <q-card class="wb-card" :class="{ 'inactive': !a.isActive }">
          <q-card-section class="row items-start no-wrap">
            <div class="col">
              <div class="text-weight-bold">{{ a.title }} <q-badge v-if="!a.isActive" color="grey-6" label="inativo" /></div>
              <div class="text-body2 content">{{ a.content }}</div>
            </div>
            <template v-if="canEdit">
              <q-btn flat round dense icon="edit" aria-label="Editar" @click="openForm(a)" />
              <q-btn flat round dense icon="delete" color="negative" aria-label="Excluir" @click="remove(a)" />
            </template>
          </q-card-section>
        </q-card>
      </div>
    </div>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 620px; max-width: 95vw">
        <q-card-section class="text-h6">{{ form.id ? 'Editar artigo' : 'Novo artigo' }}</q-card-section>
        <q-form @submit="save">
          <q-card-section class="q-gutter-md">
            <q-input v-model="form.title" label="Título" outlined :rules="[(v) => !!v?.trim() || 'Informe o título']" />
            <q-input v-model="form.content" type="textarea" autogrow outlined label="Conteúdo" :input-style="{ minHeight: '160px' }"
              :rules="[(v) => !!v?.trim() || 'Escreva o conteúdo']" />
            <q-toggle v-model="form.isActive" label="Ativo (a IA usa este artigo)" />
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
const canEdit = computed(() => auth.can('SUPERVISOR'));
const rows = ref([]);
const loading = ref(true);
const saving = ref(false);
const dialog = ref(false);
const form = ref({});
const aiEnabled = ref(false);
const aiReady = ref(true);
const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });

async function load() {
  try {
    rows.value = (await api.get('/knowledge')).data;
    if (auth.can('ADMIN')) {
      const [s, st] = await Promise.all([api.get('/tenant-settings'), api.get('/ai/status')]);
      aiEnabled.value = s.data.aiSuggestEnabled;
      // Aviso só quando a empresa ligou a função mas a plataforma ainda não tem chave de IA.
      aiReady.value = !s.data.aiSuggestEnabled || st.data.available;
    }
  } catch (e) {
    fail(e);
  } finally {
    loading.value = false;
  }
}
async function saveAi(v) {
  try {
    await api.put('/tenant-settings', { aiSuggestEnabled: v });
    aiReady.value = (await api.get('/ai/status')).data.available || !v;
  } catch (e) {
    aiEnabled.value = !v;
    fail(e);
  }
}
function openForm(a) {
  form.value = a ? { ...a } : { title: '', content: '', isActive: true };
  dialog.value = true;
}
async function save() {
  saving.value = true;
  try {
    const { id, title, content, isActive } = form.value;
    if (id) await api.put(`/knowledge/${id}`, { title, content, isActive });
    else await api.post('/knowledge', { title, content, isActive });
    dialog.value = false;
    load();
  } catch (e) {
    fail(e);
  } finally {
    saving.value = false;
  }
}
function remove(a) {
  $q.dialog({ title: 'Excluir artigo', message: `Excluir "${a.title}"?`, cancel: true }).onOk(async () => {
    try {
      await api.delete(`/knowledge/${a.id}`);
      load();
    } catch (e) {
      fail(e);
    }
  });
}
onMounted(load);
</script>

<style scoped>
.content { white-space: pre-wrap; max-height: 140px; overflow: auto; color: #3a4257; }
.inactive { opacity: 0.6; }
</style>
