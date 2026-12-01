<template>
  <q-page padding>
    <div class="q-mb-md">
      <h2 class="wb-page-title">Créditos de SMS</h2>
      <div class="wb-muted">Cada SMS de até 160 caracteres usa 1 crédito. Com letras como ã, õ, á, ç ou emoji, o limite cai para 70 caracteres por crédito.</div>
    </div>
    <q-banner v-if="data && !data.enabled" rounded class="bg-orange-1 text-orange-10 q-mb-md">
      <template #avatar><q-icon name="info" /></template>
      O envio de SMS ainda não foi liberado pela plataforma. Você já pode comprar créditos; o envio começa quando a plataforma configurar a operadora.
    </q-banner>
    <div v-if="data" class="row q-col-gutter-md">
      <div class="col-12 col-md-4">
        <q-card class="wb-card full-height">
          <q-card-section class="text-center q-py-xl">
            <q-icon name="sms" size="40px" color="primary" />
            <div class="text-caption wb-muted q-mt-sm">Saldo atual</div>
            <div class="text-h3 text-weight-bold">{{ data.balance.toLocaleString('pt-BR') }}</div>
            <div class="wb-muted">créditos</div>
            <q-btn flat no-caps color="primary" icon="history" label="Ver histórico e enviar" to="/sms/historico" class="q-mt-md" />
          </q-card-section>
        </q-card>
      </div>
      <div class="col-12 col-md-8">
        <q-card class="wb-card full-height">
          <q-card-section class="text-subtitle1 text-weight-bold">Comprar créditos</q-card-section>
          <q-card-section class="row q-col-gutter-md q-pt-none">
            <div v-for="(p, i) in data.packs" :key="i" class="col-12 col-sm-4">
              <q-card flat bordered class="pack full-height">
                <q-card-section class="text-center">
                  <div class="text-h5 text-weight-bold">{{ p.credits.toLocaleString('pt-BR') }}</div>
                  <div class="wb-muted">créditos</div>
                  <div class="text-h6 text-primary q-mt-sm">{{ money(p.priceCents / 100) }}</div>
                  <div class="text-caption wb-muted">{{ money(p.priceCents / 100 / p.credits) }} por SMS</div>
                </q-card-section>
                <q-card-actions>
                  <q-btn v-if="auth.can('ADMIN')" unelevated color="primary" label="Comprar" class="full-width" :loading="buying === i" @click="buy(i)" />
                </q-card-actions>
              </q-card>
            </div>
          </q-card-section>
          <q-card-section class="text-caption wb-muted q-pt-none">A compra gera uma fatura em Financeiro. Os créditos entram assim que o pagamento é confirmado.</q-card-section>
        </q-card>
      </div>
    </div>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { useAuth } from '@/stores/auth';
import { money } from '@/utils/dates';

const $q = useQuasar();
const router = useRouter();
const auth = useAuth();
const data = ref(null);
const buying = ref(null);
function buy(i) {
  const p = data.value.packs[i];
  $q.dialog({ title: 'Comprar créditos', message: `Gerar uma fatura de ${money(p.priceCents / 100)} para ${p.credits.toLocaleString('pt-BR')} créditos de SMS?`, cancel: true }).onOk(async () => {
    buying.value = i;
    try {
      await api.post('/sms/buy', { pack: i });
      $q.notify({ type: 'positive', message: 'Fatura gerada. Pague em Financeiro para liberar os créditos.' });
      router.push('/financeiro');
    } catch (e) {
      $q.notify({ type: 'negative', message: errorMessage(e) });
    } finally {
      buying.value = null;
    }
  });
}
onMounted(async () => {
  try {
    data.value = (await api.get('/sms')).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  }
});
</script>

<style scoped>
.pack { border-radius: 14px; }
</style>
