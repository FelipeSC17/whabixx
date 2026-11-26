<template>
  <div class="auth-wrap row items-center justify-center">
    <q-card class="wb-card auth-card">
      <q-card-section class="text-center q-pt-lg">
        <img v-if="brand.logo" :src="brand.logo" :alt="brand.appName" class="logo" />
        <h1 class="text-h5 text-weight-bold q-mt-sm q-mb-xs">Criar conta no {{ brand.appName }}</h1>
        <div class="wb-muted">Cadastre sua empresa e comece a atender</div>
        <q-badge v-if="ref" outline color="positive" class="q-mt-sm" label="Indicação aplicada" />
      </q-card-section>
      <q-form class="q-pa-lg q-gutter-md" @submit="submit">
        <div v-if="plans.length > 1">
          <div class="text-caption wb-muted q-mb-xs">Plano</div>
          <div class="row q-col-gutter-sm">
            <div v-for="p in plans" :key="p.id" class="col-12 col-sm-6">
              <button type="button" class="plan-opt full-width" :class="{ active: form.planId === p.id }" @click="form.planId = p.id">
                <div class="text-weight-bold">{{ p.name }}</div>
                <div class="text-caption">{{ p.priceCents ? `${money(p.priceCents / 100)}/mês` : 'Grátis' }}<span v-if="p.priceCents && p.trialDays"> · {{ p.trialDays }} dias grátis</span></div>
                <div class="text-caption wb-muted">{{ p.maxUsers }} usuários · {{ p.maxConnections }} conexões</div>
              </button>
            </div>
          </div>
        </div>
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
        <div class="text-caption text-center wb-muted">
          Ao criar a conta você concorda com os <router-link to="/termos" target="_blank">termos de uso</router-link>
          e a <router-link to="/privacidade" target="_blank">política de privacidade</router-link>.
        </div>
        <div class="text-center">Já tem conta? <router-link to="/login">Entrar</router-link></div>
      </q-form>
    </q-card>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref as vref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuth } from '@/stores/auth';
import { useBranding } from '@/stores/branding';
import { api, errorMessage } from '@/api';
import { money } from '@/utils/dates';

const auth = useAuth();
const brand = useBranding();
const router = useRouter();
const route = useRoute();
const ref = String(route.query.ref || localStorage.getItem('whabixx.ref') || '');
const plans = vref([]);
const form = reactive({ companyName: '', name: '', email: '', password: '', planId: null });
const loading = vref(false);
const error = vref('');

async function submit() {
  loading.value = true;
  error.value = '';
  try {
    await auth.signup({ ...form, planId: form.planId || undefined, ref: ref || undefined });
    localStorage.removeItem('whabixx.ref');
    router.push('/home');
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}
onMounted(async () => {
  brand.load();
  try {
    plans.value = (await api.get('/plans/public')).data;
    form.planId = plans.value[0]?.id ?? null;
  } catch {
    /* sem planos públicos: o servidor escolhe */
  }
});
</script>

<style scoped>
.auth-wrap { min-height: 100vh; padding: 16px; background: linear-gradient(135deg, #efeafe, #e6f6f3); }
.auth-card { width: 100%; max-width: 480px; }
.logo { max-height: 48px; max-width: 200px; }
.plan-opt { text-align: left; border: 1px solid #ddd6f7; border-radius: 12px; padding: 10px 12px; background: #fff; cursor: pointer; font: inherit; color: inherit; transition: border-color 0.15s, box-shadow 0.15s; }
.plan-opt:hover, .plan-opt:focus-visible { border-color: var(--q-primary); outline: none; }
.plan-opt.active { border-color: var(--q-primary); box-shadow: 0 0 0 1px var(--q-primary); background: #f7f4ff; }
</style>
