<template>
  <q-page padding>
    <div class="row items-center q-mb-md">
      <div class="col">
        <h2 class="wb-page-title">Marca</h2>
        <div class="wb-muted">Nome, logo, cor e textos que seus clientes veem no login, no cadastro e dentro do sistema</div>
      </div>
      <q-btn color="primary" unelevated icon="save" label="Salvar" :loading="saving" :disable="!form" @click="save" />
    </div>

    <template v-if="form">
      <q-banner v-if="error" class="bg-red-1 text-negative rounded-borders q-mb-md">{{ error }}</q-banner>
      <div class="row q-col-gutter-md">
        <div class="col-12 col-md-7">
          <q-card class="wb-card q-mb-md">
            <q-card-section class="q-gutter-md">
              <q-input v-model="form.appName" outlined label="Nome do sistema" />
              <q-input v-model="form.tagline" outlined label="Frase de apresentação" hint="Aparece embaixo do nome no login" />
              <div class="row items-center q-gutter-md">
                <div>
                  <div class="text-caption wb-muted">Cor principal</div>
                  <input v-model="form.primaryColor" type="color" class="swatch" aria-label="Cor principal" />
                </div>
                <q-input v-model="form.primaryColor" outlined dense style="width: 130px" label="Código" />
              </div>
              <div>
                <div class="text-caption wb-muted q-mb-xs">Logo (PNG, JPG, SVG ou WebP, até 200 KB)</div>
                <div class="row items-center q-gutter-sm">
                  <q-file v-model="file" outlined dense accept="image/png,image/jpeg,image/svg+xml,image/webp" label="Escolher arquivo" style="min-width: 240px" @update:model-value="readLogo" />
                  <q-btn v-if="form.logo" flat dense no-caps color="negative" icon="close" label="Remover logo" @click="form.logo = ''" />
                </div>
              </div>
            </q-card-section>
          </q-card>
          <q-card class="wb-card q-mb-md">
            <q-card-section class="q-gutter-md">
              <div class="text-subtitle1 text-weight-medium">Suporte</div>
              <q-input v-model="form.supportWhatsapp" outlined dense label="WhatsApp do suporte (com DDI e DDD)" hint="Ex.: 5511999990000 — aparece na Central de ajuda" />
              <q-input v-model="form.supportEmail" outlined dense type="email" label="E-mail do suporte" />
              <q-input v-model="form.website" outlined dense label="Site (opcional)" placeholder="https://" />
            </q-card-section>
          </q-card>
          <q-card class="wb-card">
            <q-card-section class="q-gutter-md">
              <div class="text-subtitle1 text-weight-medium">Termos e privacidade</div>
              <div class="text-caption wb-muted">Publicados em {{ origin }}/#/termos e {{ origin }}/#/privacidade, com link no login e no cadastro. Revise com um advogado antes de publicar.</div>
              <q-input v-model="form.termsText" type="textarea" outlined label="Termos de uso" :input-style="{ minHeight: '160px' }" />
              <q-input v-model="form.privacyText" type="textarea" outlined label="Política de privacidade" :input-style="{ minHeight: '160px' }" />
            </q-card-section>
          </q-card>
        </div>
        <div class="col-12 col-md-5">
          <div class="text-caption wb-muted q-mb-xs">Prévia do login</div>
          <div class="preview">
            <div class="preview-card text-center">
              <img v-if="form.logo" :src="form.logo" alt="Prévia do logo" class="preview-logo" />
              <div v-else class="preview-avatar" :style="{ background: form.primaryColor }">{{ (form.appName || 'W')[0].toUpperCase() }}</div>
              <div class="text-h6 text-weight-bold q-mt-sm">Entrar no {{ form.appName || '…' }}</div>
              <div class="text-caption wb-muted">{{ form.tagline }}</div>
              <div class="fake-input" /><div class="fake-input" />
              <div class="fake-btn" :style="{ background: form.primaryColor }">ENTRAR</div>
            </div>
          </div>
        </div>
      </div>
    </template>
  </q-page>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { useBranding } from '@/stores/branding';

const $q = useQuasar();
const brand = useBranding();
const form = ref(null);
const file = ref(null);
const saving = ref(false);
const error = ref('');
const origin = window.location.origin;

function readLogo(f) {
  if (!f) return;
  if (f.size > 200 * 1024) {
    $q.notify({ type: 'warning', message: 'A imagem passa de 200 KB. Reduza o tamanho e tente de novo.' });
    file.value = null;
    return;
  }
  const r = new FileReader();
  r.onload = () => (form.value.logo = String(r.result));
  r.readAsDataURL(f);
}
async function save() {
  saving.value = true;
  error.value = '';
  try {
    await api.put('/saas/branding', form.value);
    await brand.load(true);
    $q.notify({ type: 'positive', message: 'Marca atualizada' });
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
onMounted(async () => {
  try {
    form.value = (await api.get('/public/branding')).data;
  } catch (e) {
    error.value = errorMessage(e);
  }
});
</script>

<style scoped>
.swatch { width: 48px; height: 40px; border: none; background: none; padding: 0; cursor: pointer; }
.preview { background: linear-gradient(135deg, #efeafe, #e6f6f3); border-radius: 18px; padding: 28px; position: sticky; top: 16px; }
.preview-card { background: #fff; border-radius: 16px; padding: 24px; box-shadow: 0 6px 24px rgba(40, 30, 90, 0.1); }
.preview-logo { max-height: 48px; max-width: 180px; }
.preview-avatar { width: 48px; height: 48px; border-radius: 50%; color: #fff; display: inline-flex; align-items: center; justify-content: center; font-weight: 700; font-size: 20px; }
.fake-input { height: 36px; border: 1px solid #e0dcef; border-radius: 6px; margin-top: 12px; }
.fake-btn { height: 38px; border-radius: 6px; margin-top: 14px; color: #fff; font-weight: 600; display: flex; align-items: center; justify-content: center; font-size: 13px; }
</style>
