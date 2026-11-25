<template>
  <div class="auth-wrap row items-center justify-center">
    <q-card class="wb-card auth-card">
      <q-card-section class="text-center q-pt-lg">
        <h1 class="text-h5 text-weight-bold q-mt-none q-mb-xs">Criar conta no Whabixx</h1>
        <div class="wb-muted">Cadastre sua empresa e comece a atender</div>
      </q-card-section>
      <q-form class="q-pa-lg q-gutter-md" @submit="submit">
        <q-input v-model="form.companyName" label="Nome da empresa" outlined
          :rules="[(v) => (v && v.trim().length >= 2) || 'Mínimo 2 caracteres']" />
        <q-input v-model="form.name" label="Seu nome" outlined autocomplete="name"
          :rules="[(v) => (v && v.trim().length >= 2) || 'Mínimo 2 caracteres']" />
        <q-input v-model="form.email" type="email" label="E-mail" outlined autocomplete="email"
          :rules="[(v) => !!v || 'Informe o e-mail']" />
        <q-input v-model="form.password" type="password" label="Senha" outlined autocomplete="new-password"
          hint="Mínimo 8 caracteres" :rules="[(v) => (v && v.length >= 8) || 'Mínimo 8 caracteres']" />
        <q-banner v-if="error" class="bg-red-1 text-negative rounded-borders" dense>{{ error }}</q-banner>
        <q-btn type="submit" color="primary" label="Criar conta" class="full-width" size="lg" unelevated :loading="loading" />
        <div class="text-center">Já tem conta? <router-link to="/login">Entrar</router-link></div>
      </q-form>
    </q-card>
  </div>
</template>

<script setup>
import { reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useAuth } from '@/stores/auth';
import { errorMessage } from '@/api';

const auth = useAuth();
const router = useRouter();
const form = reactive({ companyName: '', name: '', email: '', password: '' });
const loading = ref(false);
const error = ref('');

async function submit() {
  loading.value = true;
  error.value = '';
  try {
    await auth.signup({ ...form });
    router.push('/home');
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.auth-wrap { min-height: 100vh; padding: 16px; background: linear-gradient(135deg, #efeafe, #e6f6f3); }
.auth-card { width: 100%; max-width: 440px; }
</style>
