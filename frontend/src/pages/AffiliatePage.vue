<template>
  <q-page padding>
    <div class="q-mb-md">
      <h2 class="wb-page-title">Indique e ganhe</h2>
      <div class="wb-muted">Indique o {{ brand.appName }} para outras empresas e receba uma parte do que elas pagarem</div>
    </div>

    <q-card v-if="data && !data.enabled" class="wb-card">
      <q-card-section class="text-center q-pa-xl wb-muted">
        <q-icon name="handshake" size="40px" /><br />
        O programa de indicação ainda não está aberto.
      </q-card-section>
    </q-card>

    <template v-else-if="data">
      <div class="row q-col-gutter-md q-mb-md">
        <div class="col-12 col-md-7">
          <q-card class="wb-card full-height">
            <q-card-section>
              <div class="text-subtitle1 text-weight-medium">Seu link de indicação</div>
              <div class="text-caption wb-muted q-mb-sm">
                Você recebe <b>{{ data.percent }}%</b> de cada fatura paga pelas empresas que se cadastrarem por ele{{ data.months ? `, durante ${data.months} meses` : '' }}.
              </div>
              <div class="link-box row items-center no-wrap">
                <div class="col ellipsis">{{ link }}</div>
                <q-btn flat dense round icon="content_copy" aria-label="Copiar link" @click="copy" />
              </div>
            </q-card-section>
          </q-card>
        </div>
        <div class="col-6 col-md">
          <q-card class="wb-card full-height"><q-card-section>
            <div class="text-caption wb-muted">A receber</div>
            <div class="text-h5 text-weight-bold text-positive">{{ money(data.totals.pending / 100) }}</div>
          </q-card-section></q-card>
        </div>
        <div class="col-6 col-md">
          <q-card class="wb-card full-height"><q-card-section>
            <div class="text-caption wb-muted">Já recebido</div>
            <div class="text-h5 text-weight-bold">{{ money(data.totals.paid / 100) }}</div>
          </q-card-section></q-card>
        </div>
      </div>

      <q-card class="wb-card q-mb-md">
        <q-card-section class="row items-center q-col-gutter-sm">
          <div class="col-12 col-sm">
            <div class="text-subtitle2">Chave Pix para receber</div>
            <div class="text-caption wb-muted">As comissões são pagas pela plataforma nesta chave.</div>
          </div>
          <q-input v-model="pix" outlined dense placeholder="CPF, CNPJ, e-mail, telefone ou chave aleatória" class="col-12 col-sm-5" />
          <div class="col-auto"><q-btn unelevated color="primary" label="Salvar" :loading="saving" @click="savePix" /></div>
        </q-card-section>
      </q-card>

      <div class="row q-col-gutter-md">
        <div class="col-12 col-md-5">
          <q-card class="wb-card full-height">
            <q-card-section class="text-subtitle1 text-weight-medium">Empresas indicadas ({{ data.referred.length }})</q-card-section>
            <div v-if="!data.referred.length" class="q-pa-md q-pt-none wb-muted text-caption">Ninguém ainda. Compartilhe seu link!</div>
            <q-list dense separator>
              <q-item v-for="r in data.referred" :key="r.id">
                <q-item-section>{{ r.name }}<q-item-label caption>{{ r.plan.name }} · desde {{ new Date(r.createdAt).toLocaleDateString('pt-BR') }}</q-item-label></q-item-section>
                <q-item-section side><q-badge :color="r.status === 'ACTIVE' ? 'positive' : 'grey-6'" :label="r.status === 'ACTIVE' ? 'Ativa' : 'Inativa'" /></q-item-section>
              </q-item>
            </q-list>
          </q-card>
        </div>
        <div class="col-12 col-md-7">
          <q-card class="wb-card full-height">
            <q-card-section class="text-subtitle1 text-weight-medium">Comissões</q-card-section>
            <div v-if="!data.commissions.length" class="q-pa-md q-pt-none wb-muted text-caption">As comissões aparecem quando as empresas indicadas pagarem.</div>
            <q-list dense separator>
              <q-item v-for="c in data.commissions" :key="c.id">
                <q-item-section>{{ c.company }}<q-item-label caption>{{ new Date(c.createdAt).toLocaleDateString('pt-BR') }}</q-item-label></q-item-section>
                <q-item-section side class="text-right">
                  <div class="text-weight-bold text-dark">{{ money(c.amountCents / 100) }}</div>
                  <q-badge :color="c.status === 'PAID' ? 'positive' : 'orange-8'" :label="c.status === 'PAID' ? 'Paga' : 'A receber'" />
                </q-item-section>
              </q-item>
            </q-list>
          </q-card>
        </div>
      </div>
    </template>
  </q-page>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { copyToClipboard, useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { useBranding } from '@/stores/branding';
import { money } from '@/utils/dates';

const $q = useQuasar();
const brand = useBranding();
const data = ref(null);
const pix = ref('');
const saving = ref(false);
const link = computed(() => `${window.location.origin}/#/indicacao/${data.value?.code ?? ''}`);
async function copy() {
  await copyToClipboard(link.value);
  $q.notify({ type: 'positive', message: 'Link copiado' });
}
async function savePix() {
  saving.value = true;
  try {
    await api.put('/affiliate/payout', { pixKey: pix.value });
    $q.notify({ type: 'positive', message: 'Chave salva' });
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    saving.value = false;
  }
}
onMounted(async () => {
  try {
    data.value = (await api.get('/affiliate')).data;
    pix.value = data.value.payoutPix;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  }
});
</script>

<style scoped>
.link-box { background: #f4f1ff; border-radius: 10px; padding: 4px 6px 4px 12px; }
</style>
