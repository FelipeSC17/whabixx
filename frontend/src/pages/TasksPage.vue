<template>
  <q-page padding>
    <div class="row items-center q-mb-md q-col-gutter-sm">
      <div class="col-12 col-lg">
        <h2 class="wb-page-title">Tarefas</h2>
        <div class="wb-muted">O que precisa ser feito, por quem e até quando</div>
      </div>
      <div v-if="auth.can('SUPERVISOR')" class="col-auto">
        <q-select v-model="assigneeId" :options="assigneeOptions" emit-value map-options outlined dense label="De quem" style="min-width: 180px" @update:model-value="load" />
      </div>
      <div class="col-auto">
        <q-btn color="primary" unelevated icon="add_task" label="Nova tarefa" @click="openForm(null)" />
      </div>
    </div>

    <q-tabs v-model="status" dense align="left" active-color="primary" indicator-color="primary" class="q-mb-sm" @update:model-value="load">
      <q-tab name="today" label="Para hoje" no-caps />
      <q-tab name="overdue" label="Atrasadas" no-caps />
      <q-tab name="open" label="Todas abertas" no-caps />
      <q-tab name="done" label="Concluídas" no-caps />
    </q-tabs>

    <q-card class="wb-card">
      <q-inner-loading :showing="loading" />
      <div v-if="!loading && !rows.length" class="text-center q-pa-xl wb-muted">
        <q-icon name="task_alt" size="40px" class="q-mb-sm" /><br />
        {{ emptyText[status] }}
      </div>
      <q-list separator>
        <q-item v-for="t in rows" :key="t.id" class="q-py-sm">
          <q-item-section side top>
            <q-checkbox :model-value="t.done" color="positive" :aria-label="`Concluir ${t.title}`" @update:model-value="toggle(t)" />
          </q-item-section>
          <q-item-section class="cursor-pointer" @click="openForm(t)">
            <q-item-label :class="{ 'text-strike wb-muted': t.done }" class="text-weight-medium">
              <q-icon v-if="t.priority === 'HIGH'" name="priority_high" color="negative" size="18px" />{{ t.title }}
            </q-item-label>
            <q-item-label caption class="row items-center q-gutter-x-sm">
              <span v-if="t.dueAt" :class="{ 'text-negative text-weight-bold': overdue(t) }"><q-icon name="schedule" size="14px" /> {{ fmtDateTime(t.dueAt) }}</span>
              <span v-else>Sem prazo</span>
              <span v-if="t.assignee"><q-icon name="person" size="14px" /> {{ t.assignee.name }}</span>
              <span v-if="t.contact"><q-icon name="contacts" size="14px" /> {{ t.contact.name }}</span>
              <span v-if="t.deal"><q-icon name="view_kanban" size="14px" /> {{ t.deal.title }}</span>
            </q-item-label>
            <q-item-label v-if="t.description" caption class="desc">{{ t.description }}</q-item-label>
          </q-item-section>
          <q-item-section side>
            <q-btn flat round dense icon="delete_outline" aria-label="Excluir" @click="remove(t)" />
          </q-item-section>
        </q-item>
      </q-list>
    </q-card>

    <q-dialog v-model="dialog" persistent>
      <q-card class="wb-card" style="width: 520px; max-width: 95vw">
        <q-card-section class="text-h6">{{ form.id ? 'Editar tarefa' : 'Nova tarefa' }}</q-card-section>
        <q-card-section class="q-gutter-md">
          <q-input v-model="form.title" outlined label="O que fazer" autofocus />
          <q-input v-model="form.description" type="textarea" autogrow outlined label="Detalhes (opcional)" />
          <div class="row q-col-gutter-md">
            <q-input v-model="form.dueAt" type="datetime-local" outlined stack-label label="Prazo" class="col-7" />
            <q-select v-model="form.priority" :options="priorities" emit-value map-options outlined label="Prioridade" class="col-5" />
          </div>
          <q-select v-model="form.assigneeId" :options="userOptions" emit-value map-options clearable outlined label="Responsável" />
          <ContactSelect v-model="form.contactId" :initial="form.contact" label="Contato relacionado (opcional)" />
          <q-banner v-if="error" dense class="bg-red-1 text-negative rounded-borders">{{ error }}</q-banner>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancelar" v-close-popup />
          <q-btn color="primary" unelevated label="Salvar" :loading="saving" :disable="!form.title" @click="save" />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { useAuth } from '@/stores/auth';
import ContactSelect from '@/components/ContactSelect.vue';
import { fmtDateTime, fromLocalInput, toLocalInput } from '@/utils/dates';

const $q = useQuasar();
const auth = useAuth();
const status = ref('today');
const assigneeId = ref('all');
const rows = ref([]);
const users = ref([]);
const loading = ref(false);
const dialog = ref(false);
const saving = ref(false);
const error = ref('');
const form = ref({});
const priorities = [
  { value: 'LOW', label: 'Baixa' },
  { value: 'MEDIUM', label: 'Normal' },
  { value: 'HIGH', label: 'Alta' },
];
const emptyText = { today: 'Nada para hoje. 🎉', overdue: 'Nenhuma tarefa atrasada.', open: 'Nenhuma tarefa aberta.', done: 'Nenhuma tarefa concluída ainda.' };
const userOptions = computed(() => users.value.map((u) => ({ value: u.id, label: u.name })));
const assigneeOptions = computed(() => [{ value: 'all', label: 'Todos' }, { value: 'mine', label: 'Minhas' }, ...userOptions.value]);
const overdue = (t) => !t.done && t.dueAt && new Date(t.dueAt) < new Date();
const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });

async function load() {
  loading.value = true;
  const a = assigneeId.value;
  try {
    rows.value = (await api.get('/tasks', { params: { status: status.value, mine: a === 'mine' || undefined, assigneeId: typeof a === 'number' ? a : undefined } })).data;
  } catch (e) {
    fail(e);
  } finally {
    loading.value = false;
  }
}
function openForm(t) {
  error.value = '';
  form.value = t
    ? { ...t, dueAt: toLocalInput(t.dueAt) }
    : { title: '', description: '', dueAt: '', priority: 'MEDIUM', assigneeId: auth.user?.id ?? null, contactId: null, contact: null };
  dialog.value = true;
}
async function save() {
  saving.value = true;
  error.value = '';
  const f = form.value;
  const body = { title: f.title, description: f.description || null, dueAt: fromLocalInput(f.dueAt), priority: f.priority, assigneeId: f.assigneeId ?? null, contactId: f.contactId ?? null };
  try {
    if (f.id) await api.put(`/tasks/${f.id}`, body);
    else await api.post('/tasks', body);
    dialog.value = false;
    load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
async function toggle(t) {
  try {
    Object.assign(t, (await api.post(`/tasks/${t.id}/toggle`)).data);
    setTimeout(load, 400);
  } catch (e) {
    fail(e);
  }
}
function remove(t) {
  $q.dialog({ title: 'Excluir tarefa', message: `Excluir "${t.title}"?`, cancel: true }).onOk(async () => {
    try {
      await api.delete(`/tasks/${t.id}`);
      load();
    } catch (e) {
      fail(e);
    }
  });
}
onMounted(async () => {
  if (!auth.can('SUPERVISOR')) assigneeId.value = 'all';
  try {
    users.value = (await api.get('/users/directory')).data;
  } catch (e) {
    fail(e);
  }
  load();
});
</script>

<style scoped>
.desc { white-space: pre-wrap; }
</style>
