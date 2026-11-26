<template>
  <div class="public-bg flex flex-center q-pa-md">
    <q-card class="public-card text-center">
      <q-card-section class="q-pa-xl">
        <q-avatar v-if="!brand.logo" color="primary" text-color="white" size="56px" class="text-weight-bold text-h5">{{ brand.initial }}</q-avatar>
        <img v-else :src="brand.logo" :alt="brand.appName" class="logo" />
        <template v-if="company">
          <div class="text-h5 q-mt-md">{{ company }} indicou o {{ brand.appName }} para você</div>
          <div class="wb-muted q-mt-sm">{{ brand.tagline }}. Crie sua conta e comece com o período de teste grátis.</div>
          <q-btn unelevated color="primary" size="lg" label="Criar minha conta" class="q-mt-lg" :to="{ path: '/signup', query: { ref: code } }" />
        </template>
        <template v-else-if="notFound">
          <div class="text-h6 q-mt-md">Indicação não encontrada</div>
          <div class="wb-muted">O link pode estar errado ou o programa foi encerrado. Você ainda pode criar sua conta normalmente.</div>
          <q-btn flat color="primary" label="Criar conta" class="q-mt-md" to="/signup" />
        </template>
        <q-spinner v-else color="primary" size="32px" class="q-mt-lg" />
      </q-card-section>
    </q-card>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { api } from '@/api';
import { useBranding } from '@/stores/branding';

const route = useRoute();
const brand = useBranding();
const code = String(route.params.code || '');
const company = ref('');
const notFound = ref(false);
onMounted(async () => {
  brand.load();
  try {
    company.value = (await api.get(`/public/referral/${encodeURIComponent(code)}`)).data.company;
    localStorage.setItem('whabixx.ref', code);
  } catch {
    notFound.value = true;
  }
});
</script>

<style scoped>
.public-bg { min-height: 100vh; background: linear-gradient(160deg, #efe9ff 0%, #f8f6fd 55%, #fff 100%); }
.public-card { width: 480px; max-width: 100%; border-radius: 20px; box-shadow: 0 10px 40px rgba(80, 60, 160, 0.12); }
.logo { max-height: 56px; max-width: 200px; }
</style>
