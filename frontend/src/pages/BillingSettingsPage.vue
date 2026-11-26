<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Recebimentos</h2>
        <div class="wb-muted">Como as empresas pagam a plataforma, quando a fatura é gerada e o programa de indicação</div>
      </div>
      <q-btn color="primary" unelevated icon="save" label="Salvar" :loading="saving" :disable="!cfg" @click="save" />
    </div>

    <template v-if="cfg">
      <q-banner v-if="error" class="bg-red-1 text-negative rounded-borders q-mb-md">{{ error }}</q-banner>

      <q-card class="wb-card q-mb-md">
        <q-card-section>
          <div class="text-subtitle1 text-weight-medium"><q-icon name="pix" /> Pix na sua chave</div>
          <div class="text-caption wb-muted q-mb-md">O {{ brand.appName }} gera o QR code e o “copia e cola” de cada fatura com o valor certo. Você confere o recebimento no banco e confirma em Financeiro da plataforma.</div>
          <div class="row q-col-gutter-md">
            <q-input v-model="cfg.pixKey" outlined dense label="Chave Pix" hint="CPF, CNPJ, e-mail, telefone (+55...) ou chave aleatória" class="col-12 col-md-5" />
            <q-input v-model="cfg.pixName" outlined dense label="Nome do recebedor" class="col-12 col-sm-6 col-md-4" />
            <q-input v-model="cfg.pixCity" outlined dense label="Cidade" class="col-12 col-sm-6 col-md-3" />
          </div>
        </q-card-section>
      </q-card>

      <q-card class="wb-card q-mb-md">
        <q-card-section>
          <div class="text-subtitle1 text-weight-medium"><q-icon name="bolt" /> Cobrança automática</div>
          <div class="text-caption wb-muted q-mb-md">Com um gateway, o cliente paga por Pix, boleto ou cartão e a confirmação chega sozinha.</div>
          <q-option-group v-model="cfg.gateway" :options="gateways" type="radio" inline class="q-mb-md" />
          <template v-if="cfg.gateway === 'asaas'">
            <div class="row q-col-gutter-md items-start">
              <q-input v-model="asaasKey" outlined dense type="password" autocomplete="off" class="col-12 col-md-6"
                :label="cfg.asaasKeySet ? 'Chave de API do Asaas (já salva — preencha só para trocar)' : 'Chave de API do Asaas'" />
              <div class="col-12 col-md-6">
                <q-toggle v-model="cfg.asaasSandbox" label="Ambiente de testes (sandbox)" />
              </div>
            </div>
            <div class="q-mt-md">
              <div class="text-caption text-weight-bold">No painel do Asaas, cadastre o aviso de pagamento (webhook):</div>
              <div class="copy-row row items-center no-wrap q-mt-xs">
                <div class="col ellipsis text-caption">URL: {{ cfg.webhookUrl }}</div>
                <q-btn flat dense round size="sm" icon="content_copy" aria-label="Copiar URL" @click="copy(cfg.webhookUrl)" />
              </div>
              <div class="copy-row row items-center no-wrap q-mt-xs">
                <div class="col ellipsis text-caption">Token de autenticação: {{ showToken ? cfg.webhookToken : '••••••••••••' }}</div>
                <q-btn flat dense round size="sm" :icon="showToken ? 'visibility_off' : 'visibility'" :aria-label="showToken ? 'Esconder token' : 'Mostrar token'" @click="showToken = !showToken" />
                <q-btn flat dense round size="sm" icon="content_copy" aria-label="Copiar token" @click="copy(cfg.webhookToken)" />
              </div>
              <div class="text-caption wb-muted q-mt-xs">Eventos: “Cobrança recebida” e “Cobrança confirmada”.</div>
            </div>
          </template>
        </q-card-section>
      </q-card>

      <q-card class="wb-card q-mb-md">
        <q-card-section>
          <div class="text-subtitle1 text-weight-medium"><q-icon name="event_repeat" /> Faturas e atrasos</div>
          <div class="row q-col-gutter-md q-mt-xs items-center">
            <q-input v-model.number="cfg.daysBefore" type="number" min="0" max="30" outlined dense label="Gerar a fatura quantos dias antes" class="col-12 col-sm-4" />
            <div class="col-12 col-sm-4"><q-toggle v-model="cfg.autoBlock" label="Suspender acesso em caso de atraso" /></div>
            <q-input v-if="cfg.autoBlock" v-model.number="cfg.graceDays" type="number" min="0" max="60" outlined dense label="Depois de quantos dias de atraso" class="col-12 col-sm-4" />
          </div>
          <div class="text-caption wb-muted q-mt-sm">Suspensa, a equipe da empresa não entra; só o administrador consegue acessar o Financeiro para pagar. Ao confirmar o pagamento, tudo volta na hora.</div>
        </q-card-section>
      </q-card>

      <q-card class="wb-card">
        <q-card-section>
          <div class="text-subtitle1 text-weight-medium"><q-icon name="handshake" /> Indique e ganhe</div>
          <q-toggle v-model="cfg.affiliate.enabled" label="Programa de indicação ativo" />
          <div v-if="cfg.affiliate.enabled" class="row q-col-gutter-md q-mt-xs">
            <q-input v-model.number="cfg.affiliate.percent" type="number" min="0" max="90" outlined dense label="Comissão (% de cada fatura paga)" class="col-12 col-sm-4" suffix="%" />
            <q-input v-model.number="cfg.affiliate.months" type="number" min="0" max="120" outlined dense label="Por quantos meses (0 = sempre)" class="col-12 col-sm-4" />
          </div>
        </q-card-section>
      </q-card>
    </template>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { copyToClipboard, useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { useBranding } from '@/stores/branding';

const $q = useQuasar();
const brand = useBranding();
const cfg = ref(null);
const asaasKey = ref('');
const saving = ref(false);
const error = ref('');
const showToken = ref(false);
const gateways = [
  { value: 'none', label: 'Só Pix manual' },
  { value: 'asaas', label: 'Asaas (Pix, boleto e cartão)' },
];
async function load() {
  cfg.value = (await api.get('/saas/billing/config')).data;
}
async function copy(v) {
  await copyToClipboard(v);
  $q.notify({ type: 'positive', message: 'Copiado' });
}
async function save() {
  saving.value = true;
  error.value = '';
  const c = cfg.value;
  try {
    await api.put('/saas/billing/config', {
      pixKey: c.pixKey, pixName: c.pixName, pixCity: c.pixCity, gateway: c.gateway, asaasSandbox: c.asaasSandbox,
      asaasApiKey: asaasKey.value || undefined, daysBefore: Number(c.daysBefore), autoBlock: c.autoBlock, graceDays: Number(c.graceDays),
      affiliate: { enabled: c.affiliate.enabled, percent: Number(c.affiliate.percent), months: Number(c.affiliate.months) },
    });
    asaasKey.value = '';
    $q.notify({ type: 'positive', message: 'Recebimentos salvos' });
    await load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
onMounted(() => load().catch((e) => (error.value = errorMessage(e))));
</script>

<style scoped>
.copy-row { background: #f4f1ff; border-radius: 8px; padding: 2px 4px 2px 10px; max-width: 720px; }
</style>
