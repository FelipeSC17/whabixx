<template>
  <q-page padding>
    <div class="q-mb-md">
      <h2 class="wb-page-title">Financeiro</h2>
      <div class="wb-muted">Seu plano, faturas e forma de pagamento</div>
    </div>

    <q-banner v-if="data?.tenant.blockedReason === 'BILLING'" class="bg-red-1 text-negative rounded-borders q-mb-md">
      <template #avatar><q-icon name="lock" /></template>
      O acesso da equipe está suspenso por falta de pagamento. Assim que a fatura em atraso for paga, tudo volta a funcionar automaticamente.
    </q-banner>
    <q-banner v-else-if="overdue.length" class="bg-orange-1 text-orange-10 rounded-borders q-mb-md">
      <template #avatar><q-icon name="warning" /></template>
      Você tem {{ overdue.length === 1 ? 'uma fatura vencida' : `${overdue.length} faturas vencidas` }}. Pague para evitar a suspensão do acesso.
    </q-banner>

    <div v-if="data" class="row q-col-gutter-md q-mb-md">
      <div class="col-12 col-md-6">
        <q-card class="wb-card full-height">
          <q-card-section>
            <div class="text-caption wb-muted">Plano atual</div>
            <div class="row items-baseline q-gutter-x-sm">
              <div class="text-h5 text-weight-bold">{{ data.plan.name }}</div>
              <div class="text-subtitle1">{{ data.plan.priceCents ? `${money(data.plan.priceCents / 100)}/mês` : 'Gratuito' }}</div>
            </div>
            <div class="text-caption wb-muted q-mt-xs">
              {{ data.tenant.users }} de {{ data.plan.maxUsers }} usuários · {{ data.tenant.connections }} de {{ data.plan.maxConnections }} conexões
            </div>
            <div v-if="data.tenant.dueDate" class="q-mt-sm">
              Próximo vencimento: <b>{{ fmtDate(data.tenant.dueDate) }}</b>
              <span v-if="trialing" class="text-caption text-positive"> · período de teste</span>
            </div>
          </q-card-section>
          <q-card-actions>
            <q-btn flat no-caps color="primary" icon="swap_horiz" label="Trocar de plano" @click="planDialog = true" />
          </q-card-actions>
        </q-card>
      </div>
      <div class="col-12 col-md-6">
        <q-card class="wb-card full-height">
          <q-card-section>
            <div class="text-caption wb-muted q-mb-sm">Dados de cobrança</div>
            <div class="row q-col-gutter-sm">
              <q-input v-model="profile.document" outlined dense label="CPF ou CNPJ" class="col-12 col-sm-6" hint="Só números ou com pontuação — necessário para boleto e cartão" />
              <q-input v-model="profile.billingEmail" outlined dense type="email" label="E-mail do financeiro" class="col-12 col-sm-6" />
            </div>
          </q-card-section>
          <q-card-actions align="right">
            <q-btn unelevated color="primary" label="Salvar dados" :loading="savingProfile" @click="saveProfile" />
          </q-card-actions>
        </q-card>
      </div>
    </div>

    <q-card class="wb-card">
      <q-card-section class="text-subtitle1 text-weight-medium">Faturas</q-card-section>
      <div v-if="data && !data.invoices.length" class="text-center q-pa-lg wb-muted">
        Nenhuma fatura ainda. {{ data.plan.priceCents ? 'A primeira aparece alguns dias antes do vencimento.' : '' }}
      </div>
      <q-list separator>
        <q-item v-for="i in data?.invoices || []" :key="i.id" class="q-py-md">
          <q-item-section>
            <q-item-label class="text-weight-medium">{{ i.description }}</q-item-label>
            <q-item-label caption>
              Vence em {{ fmtDate(i.dueDate) }}<span v-if="i.paidAt"> · paga em {{ fmtDate(i.paidAt) }}</span>
              <span v-if="i.notifiedAt && i.status === 'PENDING'"> · pagamento informado, aguardando confirmação</span>
            </q-item-label>
          </q-item-section>
          <q-item-section side class="text-right">
            <div class="text-subtitle1 text-weight-bold text-dark">{{ money(i.amountCents / 100) }}</div>
            <q-badge :color="badge(i).color" :label="badge(i).label" />
          </q-item-section>
          <q-item-section side>
            <q-btn v-if="i.status === 'PENDING'" unelevated color="primary" no-caps label="Pagar" @click="openPay(i)" />
          </q-item-section>
        </q-item>
      </q-list>
    </q-card>

    <!-- Pagamento -->
    <q-dialog v-model="payDialog">
      <q-card class="wb-card" style="width: 460px; max-width: 95vw">
        <q-card-section class="row items-center">
          <div class="text-h6 col">Pagar fatura</div>
          <q-btn flat round dense icon="close" v-close-popup aria-label="Fechar" />
        </q-card-section>
        <q-card-section v-if="pay" class="q-pt-none">
          <div class="text-center q-mb-md">
            <div class="wb-muted">{{ pay.invoice.description }}</div>
            <div class="text-h4 text-weight-bold">{{ money(pay.invoice.amountCents / 100) }}</div>
          </div>
          <template v-if="pay.pix">
            <div class="text-subtitle2 q-mb-sm"><q-icon name="pix" /> Pix</div>
            <div class="row justify-center q-mb-sm"><QrCode :value="pay.pix" :size="200" alt="QR code do Pix" /></div>
            <div v-if="pay.pixName" class="text-caption text-center wb-muted q-mb-sm">Recebedor: {{ pay.pixName }}</div>
            <q-input :model-value="pay.pix" readonly outlined dense type="textarea" autogrow label="Pix copia e cola" input-class="text-caption" />
            <div class="row q-gutter-sm q-mt-sm">
              <q-btn unelevated color="primary" icon="content_copy" label="Copiar código" class="col" @click="copyPix" />
              <q-btn outline color="primary" label="Já paguei" class="col" :disable="!!pay.invoice.notifiedAt" @click="notify" />
            </div>
            <div class="text-caption wb-muted q-mt-xs">Depois de pagar, clique em “Já paguei”. A liberação acontece quando o pagamento for conferido.</div>
          </template>
          <template v-if="pay.paymentUrl">
            <q-separator v-if="pay.pix" class="q-my-md" />
            <q-btn unelevated color="positive" icon="open_in_new" label="Pagar com boleto, cartão ou Pix" class="full-width" :href="pay.paymentUrl" target="_blank" />
            <div class="text-caption wb-muted q-mt-xs">A confirmação é automática.</div>
          </template>
          <q-banner v-if="!pay.pix && !pay.paymentUrl" dense class="bg-orange-1 text-orange-10 rounded-borders">
            {{ pay.gatewayError || 'Forma de pagamento ainda não configurada. Fale com o suporte.' }}
          </q-banner>
        </q-card-section>
      </q-card>
    </q-dialog>

    <!-- Trocar plano -->
    <q-dialog v-model="planDialog">
      <q-card class="wb-card" style="width: 760px; max-width: 95vw">
        <q-card-section class="text-h6">Escolha o plano</q-card-section>
        <q-card-section class="row q-col-gutter-md">
          <div v-for="p in data?.plans || []" :key="p.id" class="col-12 col-sm-6 col-md-4">
            <q-card flat bordered class="plan full-height" :class="{ current: p.id === data.plan.id }">
              <q-card-section>
                <div class="text-subtitle1 text-weight-bold">{{ p.name }}</div>
                <div class="text-h5 text-weight-bold">{{ p.priceCents ? money(p.priceCents / 100) : 'Grátis' }}<span v-if="p.priceCents" class="text-caption wb-muted">/mês</span></div>
                <div v-if="p.description" class="text-caption wb-muted q-mt-xs">{{ p.description }}</div>
                <div class="q-mt-sm text-body2"><q-icon name="group" /> {{ p.maxUsers }} usuários</div>
                <div class="text-body2"><q-icon name="smartphone" /> {{ p.maxConnections }} conexões</div>
              </q-card-section>
              <q-card-actions>
                <q-btn v-if="p.id === data.plan.id" flat disable label="Plano atual" class="full-width" />
                <q-btn v-else unelevated color="primary" label="Escolher" class="full-width" :loading="changing === p.id" @click="choose(p)" />
              </q-card-actions>
            </q-card>
          </div>
        </q-card-section>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { copyToClipboard, useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { getSocket } from '@/socket';
import QrCode from '@/components/QrCode.vue';
import { money } from '@/utils/dates';

const $q = useQuasar();
const data = ref(null);
const profile = ref({ document: '', billingEmail: '' });
const savingProfile = ref(false);
const payDialog = ref(false);
const pay = ref(null);
const planDialog = ref(false);
const changing = ref(null);
const fmtDate = (d) => new Date(d).toLocaleDateString('pt-BR', { timeZone: 'UTC' });
const overdue = computed(() => (data.value?.invoices ?? []).filter((i) => i.overdue));
const trialing = computed(() => data.value && !data.value.invoices.some((i) => i.status === 'PAID') && data.value.plan.priceCents > 0);
const badge = (i) =>
  i.status === 'PAID' ? { label: 'Paga', color: 'positive' } : i.status === 'CANCELED' ? { label: 'Cancelada', color: 'grey-6' } : i.overdue ? { label: 'Vencida', color: 'negative' } : { label: 'Em aberto', color: 'orange-8' };
const fail = (e) => $q.notify({ type: 'negative', message: errorMessage(e) });

async function load() {
  try {
    data.value = (await api.get('/billing')).data;
    profile.value = { document: data.value.tenant.document ?? '', billingEmail: data.value.tenant.billingEmail ?? '' };
  } catch (e) {
    fail(e);
  }
}
async function saveProfile() {
  savingProfile.value = true;
  try {
    await api.put('/billing/profile', { document: profile.value.document || null, billingEmail: profile.value.billingEmail || null });
    $q.notify({ type: 'positive', message: 'Dados de cobrança salvos' });
  } catch (e) {
    fail(e);
  } finally {
    savingProfile.value = false;
  }
}
async function openPay(i) {
  pay.value = null;
  payDialog.value = true;
  try {
    pay.value = (await api.get(`/billing/invoices/${i.id}/pay`)).data;
  } catch (e) {
    payDialog.value = false;
    fail(e);
  }
}
async function copyPix() {
  await copyToClipboard(pay.value.pix);
  $q.notify({ type: 'positive', message: 'Código Pix copiado. Cole no app do seu banco.' });
}
async function notify() {
  try {
    pay.value.invoice = (await api.post(`/billing/invoices/${pay.value.invoice.id}/notify`)).data;
    $q.notify({ type: 'positive', message: 'Obrigado! Vamos conferir o pagamento.' });
    load();
  } catch (e) {
    fail(e);
  }
}
function choose(p) {
  $q.dialog({ title: `Mudar para ${p.name}?`, message: p.priceCents ? `As próximas faturas passam a ser de ${money(p.priceCents / 100)} por mês.` : 'Este plano é gratuito.', cancel: true }).onOk(async () => {
    changing.value = p.id;
    try {
      await api.post('/billing/plan', { planId: p.id });
      planDialog.value = false;
      $q.notify({ type: 'positive', message: `Plano alterado para ${p.name}` });
      load();
    } catch (e) {
      fail(e);
    } finally {
      changing.value = null;
    }
  });
}

const socket = getSocket();
onMounted(() => {
  load();
  socket.on('billing:update', load);
});
onBeforeUnmount(() => socket.off('billing:update', load));
</script>

<style scoped>
.plan { border-radius: 14px; }
.plan.current { border-color: var(--q-primary); box-shadow: 0 0 0 1px var(--q-primary); }
</style>
