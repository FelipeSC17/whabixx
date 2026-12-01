<template>
  <div class="auth-wrap row items-center justify-center">
    <q-card class="wb-card auth-card">
      <q-card-section class="text-center q-pt-lg">
        <img v-if="brand.logo" :src="brand.logo" :alt="brand.appName" class="logo" />
        <q-avatar v-else color="primary" text-color="white" size="56px" class="text-h5 text-weight-bold">{{ brand.initial }}</q-avatar>
        <h1 class="text-h5 text-weight-bold q-mt-md q-mb-xs">Entrar no {{ brand.appName }}</h1>
        <div class="wb-muted">{{ brand.tagline }}</div>
      </q-card-section>
      <q-form class="q-pa-lg q-gutter-md" @submit="submit">
        <q-input v-model="email" type="email" label="E-mail" outlined autocomplete="username" autofocus
          :rules="[(v) => !!v || 'Informe o e-mail']" />
        <q-input v-model="password" :type="show ? 'text' : 'password'" label="Senha" outlined
          autocomplete="current-password" :rules="[(v) => !!v || 'Informe a senha']">
          <template #append>
            <q-icon :name="show ? 'visibility_off' : 'visibility'" class="cursor-pointer"
              :aria-label="show ? 'Esconder senha' : 'Mostrar senha'" @click="show = !show" />
          </template>
        </q-input>
        <div class="text-right q-mt-none"><router-link to="/esqueci-senha" class="text-caption">Esqueci minha senha</router-link></div>
        <q-banner v-if="error" class="bg-red-1 text-negative rounded-borders" dense>{{ error }}</q-banner>
        <q-btn type="submit" color="primary" label="Entrar" class="full-width" size="lg" unelevated :loading="loading" />
        <div class="text-center">
          Ainda não tem conta? <router-link to="/signup">Criar conta</router-link>
        </div>
        <div class="text-caption text-center wb-muted">
          <router-link to="/termos">Termos de uso</router-link> · <router-link to="/privacidade">Privacidade</router-link>
        </div>
      </q-form>
    </q-card>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuth } from '@/stores/auth';
import { useBranding } from '@/stores/branding';
import { errorMessage } from '@/api';

const auth = useAuth();
const brand = useBranding();
brand.load();
const router = useRouter();
const route = useRoute();
const email = ref('');
const password = ref('');
const show = ref(false);
const loading = ref(false);
const error = ref('');

async function submit() {
  loading.value = true;
  error.value = '';
  try {
    await auth.login(email.value, password.value);
    router.push(typeof route.query.next === 'string' ? route.query.next : '/home');
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.auth-wrap { min-height: 100vh; padding: 16px; background: linear-gradient(135deg, #efeafe, #e6f6f3); }
.auth-card { width: 100%; max-width: 420px; }
.logo { max-height: 56px; max-width: 220px; }
</style>
