<template>
  <div class="form-bg q-pa-md">
    <div class="form-wrap">
      <q-card class="form-card">
        <q-inner-loading :showing="loading" />
        <q-card-section v-if="notFound" class="text-center q-pa-xl">
          <q-icon name="event_busy" size="44px" color="grey-6" />
          <div class="text-h6 q-mt-sm">Formulário indisponível</div>
          <div class="wb-muted">Este link não existe ou foi pausado.</div>
        </q-card-section>
        <q-card-section v-else-if="done" class="text-center q-pa-xl">
          <q-icon name="check_circle" size="56px" color="positive" />
          <div class="text-h6 q-mt-md">{{ done }}</div>
        </q-card-section>
        <template v-else-if="form">
          <q-card-section>
            <div class="text-caption text-uppercase text-primary text-weight-bold">{{ form.company }}</div>
            <h1 class="text-h5 q-my-xs">{{ form.title }}</h1>
            <div v-if="form.description" class="wb-muted desc">{{ form.description }}</div>
          </q-card-section>
          <q-separator />
          <q-card-section>
            <q-form class="q-gutter-md" @submit.prevent="submit">
              <template v-for="f in form.fields" :key="f.key">
                <q-select v-if="f.type === 'select'" v-model="values[f.key]" :options="f.options || []" outlined :label="label(f)"
                  :rules="f.required ? [(v) => !!v || 'Escolha uma opção'] : []" />
                <q-input v-else v-model="values[f.key]" outlined :label="label(f)" :type="f.type === 'textarea' ? 'textarea' : f.type === 'email' ? 'email' : f.type === 'phone' ? 'tel' : 'text'"
                  :autogrow="f.type === 'textarea'" :mask="f.type === 'phone' ? '(##) #####-####' : undefined" :unmasked-value="f.type === 'phone'"
                  :autocomplete="f.type === 'phone' ? 'tel' : f.type === 'email' ? 'email' : /nome/i.test(f.label) ? 'name' : 'on'"
                  :rules="f.required ? [(v) => !!(v && String(v).trim()) || 'Preencha este campo'] : []" />
              </template>
              <q-banner v-if="error" dense class="bg-red-1 text-negative rounded-borders">{{ error }}</q-banner>
              <q-btn type="submit" unelevated color="primary" size="lg" class="full-width" label="Enviar" :loading="sending" />
            </q-form>
          </q-card-section>
        </template>
      </q-card>
      <div class="text-center text-caption q-mt-md powered">Formulário por <b>{{ brand.appName }}</b></div>
    </div>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { api, errorMessage } from '@/api';
import { useBranding } from '@/stores/branding';

const route = useRoute();
const brand = useBranding();
const slug = String(route.params.slug || '');
const form = ref(null);
const values = ref({});
const loading = ref(true);
const notFound = ref(false);
const sending = ref(false);
const error = ref('');
const done = ref('');
const label = (f) => `${f.label}${f.required ? ' *' : ''}`;
// Origem: utm_source da página (se veio de um link rastreável) ou o site que indicou.
const source = (() => {
  const q = new URLSearchParams(window.location.search);
  return q.get('utm_source') || route.query.utm_source || (document.referrer ? new URL(document.referrer).hostname : '') || undefined;
})();

async function submit() {
  sending.value = true;
  error.value = '';
  try {
    const { data } = await api.post(`/public/forms/${encodeURIComponent(slug)}`, { values: values.value, source });
    done.value = data.message;
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    sending.value = false;
  }
}
onMounted(async () => {
  brand.load();
  try {
    form.value = (await api.get(`/public/forms/${encodeURIComponent(slug)}`)).data;
    document.title = `${form.value.title} · ${form.value.company}`;
  } catch {
    notFound.value = true;
  } finally {
    loading.value = false;
  }
});
</script>

<style scoped>
.form-bg { min-height: 100vh; background: linear-gradient(160deg, #efe9ff 0%, #f8f6fd 55%, #fff 100%); padding-top: 32px; }
.form-wrap { max-width: 560px; margin: 0 auto; }
.form-card { border-radius: 20px; box-shadow: 0 10px 40px rgba(80, 60, 160, 0.12); min-height: 200px; }
.desc { white-space: pre-wrap; }
.powered { color: #8a86a0; }
</style>
