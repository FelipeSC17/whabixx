<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">SMS</h2>
        <div class="wb-muted">Operadora usada para os SMS das empresas e os pacotes de créditos à venda</div>
      </div>
      <q-btn color="primary" unelevated icon="save" label="Salvar" :loading="saving" :disable="!cfg" @click="save" />
    </div>
    <template v-if="cfg">
      <q-card class="wb-card q-mb-md" style="max-width: 820px">
        <q-card-section class="q-gutter-md">
          <q-option-group v-model="cfg.provider" inline :options="providers" />
          <template v-if="cfg.provider !== 'none'">
            <div class="row q-col-gutter-sm">
              <q-input v-if="cfg.provider === 'twilio'" v-model="cfg.accountSid" outlined dense label="Account SID" class="col-12 col-sm-6" />
              <q-input v-model="secret" type="password" outlined dense autocomplete="off" class="col-12 col-sm-6"
                :label="(cfg.provider === 'twilio' ? 'Auth Token' : 'Token da API') + (cfg.secretSet ? ' (já salvo — preencha só para trocar)' : '')" />
              <q-input v-model="cfg.from" outlined dense class="col-12 col-sm-6" :label="cfg.provider === 'twilio' ? 'Número remetente (+1555...)' : 'Remetente (nome/ID cadastrado na Zenvia)'" />
            </div>
          </template>
        </q-card-section>
      </q-card>
      <q-card class="wb-card q-mb-md" style="max-width: 820px">
        <q-card-section>
          <div class="text-subtitle1 text-weight-medium q-mb-sm">Pacotes à venda</div>
          <div v-for="(p, i) in cfg.packs" :key="i" class="row q-col-gutter-sm items-center q-mb-xs">
            <q-input v-model.number="p.credits" type="number" min="1" outlined dense label="Créditos" class="col-5" />
            <q-input v-model="p.price" outlined dense label="Preço" prefix="R$" class="col-5" />
            <div class="col-2"><q-btn flat round dense icon="close" :disable="cfg.packs.length === 1" aria-label="Remover pacote" @click="cfg.packs.splice(i, 1)" /></div>
          </div>
          <q-btn flat dense no-caps color="primary" icon="add" label="Adicionar pacote" :disable="cfg.packs.length >= 8" @click="cfg.packs.push({ credits: 100, price: '15,00' })" />
          <div class="text-caption wb-muted q-mt-sm">Confira o custo por SMS na sua operadora e defina o preço com margem.</div>
        </q-card-section>
      </q-card>
      <q-card class="wb-card" style="max-width: 820px">
        <q-card-section>
          <div class="text-subtitle1 text-weight-medium q-mb-sm">Ajuste manual de créditos</div>
          <div class="row q-col-gutter-sm items-center">
            <q-select v-model="adj.tenantId" :options="tenantOptions" emit-value map-options outlined dense label="Empresa" class="col-12 col-sm-5" />
            <q-input v-model.number="adj.delta" type="number" outlined dense label="Créditos (+ ou −)" class="col-6 col-sm-3" />
            <q-input v-model="adj.note" outlined dense label="Motivo" class="col-6 col-sm-4" />
          </div>
          <q-btn outline color="primary" label="Aplicar ajuste" class="q-mt-sm" :disable="!adj.tenantId || !adj.delta" @click="adjust" />
        </q-card-section>
      </q-card>
    </template>
  </q-page>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';

const $q = useQuasar();
const cfg = ref(null);
const secret = ref('');
const saving = ref(false);
const tenants = ref([]);
const adj = ref({ tenantId: null, delta: 0, note: '' });
const providers = [
  { value: 'none', label: 'Desligado' },
  { value: 'twilio', label: 'Twilio' },
  { value: 'zenvia', label: 'Zenvia' },
];
const tenantOptions = computed(() => tenants.value.map((t) => ({ value: t.id, label: t.name })));
const toCents = (s) => Math.round(Number(String(s).replace(/\./g, '').replace(',', '.')) * 100);
async function load() {
  const { data } = await api.get('/saas/sms');
  cfg.value = { ...data, packs: data.packs.map((p) => ({ credits: p.credits, price: (p.priceCents / 100).toFixed(2).replace('.', ',') })) };
}
async function save() {
  saving.value = true;
  try {
    const c = cfg.value;
    await api.put('/saas/sms', { provider: c.provider, accountSid: c.accountSid || '', from: c.from || '', secret: secret.value || undefined, packs: c.packs.map((p) => ({ credits: Number(p.credits), priceCents: toCents(p.price) })) });
    secret.value = '';
    await load();
    $q.notify({ type: 'positive', message: 'Configuração de SMS salva' });
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    saving.value = false;
  }
}
async function adjust() {
  try {
    const { data } = await api.post(`/saas/tenants/${adj.value.tenantId}/sms-credits`, { delta: Number(adj.value.delta), note: adj.value.note || undefined });
    $q.notify({ type: 'positive', message: `Ajuste aplicado. Saldo agora: ${data.balance}` });
    adj.value = { tenantId: null, delta: 0, note: '' };
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  }
}
onMounted(async () => {
  try {
    await load();
    tenants.value = (await api.get('/tenants')).data;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  }
});
</script>
