<template>
  <q-page padding>
    <div class="q-mb-md">
      <h2 class="wb-page-title">Configurações</h2>
      <div class="wb-muted">Tudo o que ajusta o funcionamento do atendimento da sua empresa</div>
    </div>
    <div v-for="g in groups" :key="g.title" class="q-mb-lg">
      <div class="text-subtitle2 text-uppercase wb-muted q-mb-sm">{{ g.title }}</div>
      <div class="row q-col-gutter-md">
        <div v-for="i in g.items" :key="i.to" class="col-12 col-sm-6 col-lg-4">
          <q-card class="wb-card hub-card cursor-pointer" tabindex="0" role="link" @click="$router.push(i.to)" @keyup.enter="$router.push(i.to)">
            <q-card-section class="row items-center no-wrap">
              <q-avatar color="indigo-1" text-color="primary" :icon="i.icon" />
              <div class="q-ml-md">
                <div class="text-weight-bold">{{ i.label }}</div>
                <div class="text-caption wb-muted">{{ i.desc }}</div>
              </div>
            </q-card-section>
          </q-card>
        </div>
      </div>
    </div>
  </q-page>
</template>

<script setup>
const groups = [
  {
    title: 'Atendimento',
    items: [
      { to: '/horario-atendimento', icon: 'schedule', label: 'Horário de atendimento', desc: 'Dias, faixas e aviso fora do horário' },
      { to: '/distribuicao-automatica', icon: 'shuffle', label: 'Distribuição automática', desc: 'Entregar conversas aos atendentes' },
      { to: '/motivoencerramento', icon: 'flag', label: 'Motivos de encerramento', desc: 'Lista e obrigatoriedade' },
      { to: '/avaliacoes', icon: 'star_rate', label: 'Avaliação do atendimento', desc: 'Pedir nota de 1 a 5 ao encerrar' },
      { to: '/filas', icon: 'alt_route', label: 'Filas', desc: 'Setores e quem atende cada um' },
    ],
  },
  {
    title: 'Automação e IA',
    items: [
      { to: '/chatbot', icon: 'smart_toy', label: 'Chatbots', desc: 'Menus e respostas automáticas' },
      { to: '/automacao-regras', icon: 'rule', label: 'Regras de automação', desc: 'Ações por palavra-chave' },
      { to: '/baseconhecimento', icon: 'auto_awesome', label: 'Base de conhecimento e IA', desc: 'Sugestão de resposta com IA' },
      { to: '/mensagens-rapidas', icon: 'bolt', label: 'Respostas rápidas', desc: 'Atalhos com /' },
    ],
  },
  {
    title: 'Organização',
    items: [
      { to: '/usuarios', icon: 'group', label: 'Usuários', desc: 'Quem acessa e com qual perfil' },
      { to: '/equipes', icon: 'groups', label: 'Equipes', desc: 'Grupos de atendentes' },
      { to: '/etiquetas', icon: 'sell', label: 'Etiquetas', desc: 'Marcar e filtrar contatos' },
      { to: '/sessoes', icon: 'smartphone', label: 'Conexões', desc: 'Números de WhatsApp' },
    ],
  },
];
</script>

<style scoped>
.hub-card { transition: transform 0.15s ease, box-shadow 0.15s ease; }
.hub-card:hover, .hub-card:focus-visible { transform: translateY(-2px); box-shadow: 0 10px 24px rgba(24, 33, 52, 0.1); outline: none; }
</style>
