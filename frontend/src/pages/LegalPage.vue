<template>
  <div class="legal-bg q-pa-md">
    <div class="legal-wrap">
      <router-link to="/login" class="brand row items-center no-wrap q-mb-lg">
        <img v-if="brand.logo" :src="brand.logo" :alt="brand.appName" class="logo" />
        <q-avatar v-else color="primary" text-color="white" size="36px" class="text-weight-bold">{{ brand.initial }}</q-avatar>
        <span class="q-ml-sm text-h6 text-weight-bold text-dark">{{ brand.appName }}</span>
      </router-link>
      <q-card class="legal-card">
        <q-card-section class="q-pa-lg">
          <h1 class="text-h4 q-mt-none q-mb-md">{{ title }}</h1>
          <div v-if="text" class="legal-text">{{ text }}</div>
          <div v-else class="wb-muted">Este texto ainda não foi publicado.</div>
        </q-card-section>
      </q-card>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted } from 'vue';
import { useBranding } from '@/stores/branding';

const props = defineProps({ kind: { type: String, default: 'terms' } });
const brand = useBranding();
const title = computed(() => (props.kind === 'privacy' ? 'Política de privacidade' : 'Termos de uso'));
const text = computed(() => (props.kind === 'privacy' ? brand.privacyText : brand.termsText));
onMounted(() => brand.load());
</script>

<style scoped>
.legal-bg { min-height: 100vh; background: #f7f5fd; }
.legal-wrap { max-width: 820px; margin: 0 auto; padding-top: 24px; }
.legal-card { border-radius: 18px; }
.legal-text { white-space: pre-wrap; line-height: 1.7; }
.brand { text-decoration: none; }
.logo { max-height: 36px; max-width: 180px; }
</style>
