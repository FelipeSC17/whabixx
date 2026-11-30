<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Configurações gerais</h2>
        <div class="wb-muted">Como novas empresas entram na plataforma</div>
      </div>
      <q-btn color="primary" unelevated icon="save" label="Salvar" :loading="saving" :disable="!cfg" @click="save" />
    </div>
    <q-card v-if="cfg" class="wb-card" style="max-width: 720px">
      <q-card-section class="row items-center no-wrap">
        <div class="col">
          <div class="text-subtitle1 text-weight-medium">Cadastro aberto</div>
          <div class="text-caption wb-muted">Qualquer pessoa pode criar a própria empresa pela tela de cadastro. Desligado, só você cria empresas em Empresas.</div>
        </div>
        <q-toggle v-model="cfg.signupEnabled" />
      </q-card-section>
      <q-banner v-if="!cfg.signupEnv" dense class="bg-orange-1 text-orange-10 q-mx-md q-mb-md rounded-borders">
        O cadastro está desligado no servidor (variável SIGNUP_ENABLED=false). Esta chave só vale quando o servidor permitir.
      </q-banner>
      <q-separator />
      <q-card-section>
        <div class="text-subtitle1 text-weight-medium">Plano de quem se cadastra</div>
        <div class="text-caption wb-muted q-mb-sm">Usado quando a pessoa não escolhe um plano. “Automático” = o plano público mais barato.</div>
        <q-select v-model="cfg.signupPlanId" :options="planOptions" emit-value map-options outlined dense style="max-width: 360px" />
      </q-card-section>
    </q-card>
  </q-page>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';

const $q = useQuasar();
const cfg = ref(null);
const saving = ref(false);
const planOptions = computed(() => [{ value: null, label: 'Automático' }, ...(cfg.value?.plans ?? []).map((p) => ({ value: p.id, label: `${p.name}${p.isPublic ? '' : ' (não público)'}` }))]);
async function save() {
  saving.value = true;
  try {
    await api.put('/saas/settings', { signupEnabled: cfg.value.signupEnabled, signupPlanId: cfg.value.signupPlanId });
    $q.notify({ type: 'positive', message: 'Configurações salvas' });
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    saving.value = false;
  }
}
onMounted(async () => {
  try {
    cfg.value = (await api.get('/saas/settings')).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  }
});
</script>
