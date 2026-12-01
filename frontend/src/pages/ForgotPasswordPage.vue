<template>
  <div class="auth-wrap row items-center justify-center">
    <q-card class="wb-card auth-card">
      <q-card-section class="text-center q-pt-lg">
        <q-icon :name="token ? 'lock_reset' : 'mark_email_read'" size="44px" color="primary" />
        <h1 class="text-h5 text-weight-bold q-mt-sm q-mb-xs">{{ token ? 'Criar nova senha' : 'Esqueci minha senha' }}</h1>
        <div class="wb-muted">{{ token ? 'Escolha a nova senha da sua conta' : 'Informe seu e-mail e enviaremos um link para criar uma nova senha' }}</div>
      </q-card-section>

      <q-card-section v-if="done" class="text-center q-pb-lg">
        <q-banner rounded class="bg-green-1 text-green-10 text-left">
          {{ token ? 'Senha alterada! Entre com a nova senha.' : 'Se este e-mail estiver cadastrado, você vai receber o link em alguns minutos. Confira também a caixa de spam.' }}
        </q-banner>
        <q-btn unelevated color="primary" label="Ir para o login" class="q-mt-md" to="/login" />
      </q-card-section>

      <q-form v-else class="q-pa-lg q-gutter-md" @submit="submit">
        <template v-if="!token">
          <q-input v-model="email" type="email" label="E-mail" outlined autocomplete="username" autofocus :rules="[(v) => !!v || 'Informe o e-mail']" />
        </template>
        <template v-else>
          <q-input v-model="password" :type="show ? 'text' : 'password'" label="Nova senha" outlined autocomplete="new-password" autofocus
            hint="Mínimo 8 caracteres" :rules="[(v) => (v && v.length >= 8) || 'Mínimo 8 caracteres']">
            <template #append>
              <q-icon :name="show ? 'visibility_off' : 'visibility'" class="cursor-pointer" :aria-label="show ? 'Esconder senha' : 'Mostrar senha'" @click="show = !show" />
            </template>
          </q-input>
          <q-input v-model="confirm" :type="show ? 'text' : 'password'" label="Repita a nova senha" outlined autocomplete="new-password"
            :rules="[(v) => v === password || 'As senhas não são iguais']" />
        </template>
        <q-banner v-if="error" class="bg-red-1 text-negative rounded-borders" dense>{{ error }}</q-banner>
        <q-btn type="submit" color="primary" :label="token ? 'Salvar nova senha' : 'Enviar link'" class="full-width" size="lg" unelevated :loading="loading" />
        <div class="text-center"><router-link to="/login">Voltar para o login</router-link></div>
      </q-form>
    </q-card>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { useRoute } from 'vue-router';
import { api, errorMessage } from '@/api';

const route = useRoute();
const token = String(route.params.token || '');
const email = ref('');
const password = ref('');
const confirm = ref('');
const show = ref(false);
const loading = ref(false);
const done = ref(false);
const error = ref('');

async function submit() {
  loading.value = true;
  error.value = '';
  try {
    if (token) await api.post('/auth/reset', { token, password: password.value });
    else await api.post('/auth/forgot', { email: email.value });
    done.value = true;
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
</style>
