<template>
  <q-page padding>
    <div class="row items-center q-mb-md q-col-gutter-sm">
      <div class="col-12 col-md">
        <h2 class="wb-page-title">Central de ajuda</h2>
        <div class="wb-muted">Passo a passo para usar o {{ brand.appName }}</div>
      </div>
      <div class="col-auto">
        <q-input v-model="search" outlined dense clearable placeholder="O que você procura?" style="min-width: 260px">
          <template #prepend><q-icon name="search" /></template>
        </q-input>
      </div>
    </div>

    <div class="row q-col-gutter-md">
      <div class="col-12 col-md-4">
        <q-card class="wb-card">
          <q-list separator>
            <template v-for="g in groups" :key="g.name">
              <q-item-label header class="text-weight-bold">{{ g.name }}</q-item-label>
              <q-item v-for="a in g.items" :key="a.id" clickable :active="current?.id === a.id" active-class="text-primary bg-indigo-1" @click="current = a">
                <q-item-section>{{ a.title }}</q-item-section>
                <q-item-section v-if="a.videoUrl" side><q-icon name="play_circle" size="18px" /></q-item-section>
              </q-item>
            </template>
          </q-list>
          <div v-if="loaded && !groups.length" class="q-pa-lg text-center wb-muted">{{ search ? 'Nada encontrado.' : 'Ainda não há artigos.' }}</div>
        </q-card>
        <q-card v-if="brand.supportWhatsapp || brand.supportEmail" class="wb-card q-mt-md">
          <q-card-section>
            <div class="text-subtitle2">Não achou? Fale com o suporte</div>
            <q-btn v-if="brand.supportWhatsapp" flat no-caps color="positive" icon="chat" :label="`WhatsApp`" :href="`https://wa.me/${brand.supportWhatsapp.replace(/\D/g, '')}`" target="_blank" />
            <q-btn v-if="brand.supportEmail" flat no-caps color="primary" icon="mail" :label="brand.supportEmail" :href="`mailto:${brand.supportEmail}`" />
          </q-card-section>
        </q-card>
      </div>
      <div class="col-12 col-md-8">
        <q-card v-if="current" class="wb-card">
          <q-card-section>
            <div class="text-caption text-primary text-weight-bold text-uppercase">{{ current.category }}</div>
            <h3 class="text-h5 q-my-sm">{{ current.title }}</h3>
            <div v-if="embed" class="video q-mb-md"><iframe :src="embed" title="Vídeo do artigo" allowfullscreen loading="lazy" /></div>
            <q-btn v-else-if="current.videoUrl" flat no-caps color="primary" icon="play_circle" label="Assistir o vídeo" :href="current.videoUrl" target="_blank" class="q-mb-sm" />
            <div class="article">{{ current.body }}</div>
          </q-card-section>
        </q-card>
        <q-card v-else class="wb-card"><q-card-section class="text-center q-pa-xl wb-muted">Escolha um artigo ao lado.</q-card-section></q-card>
      </div>
    </div>
  </q-page>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useQuasar } from 'quasar';
import { api, errorMessage } from '@/api';
import { useBranding } from '@/stores/branding';

const $q = useQuasar();
const brand = useBranding();
const articles = ref([]);
const loaded = ref(false);
const search = ref('');
const current = ref(null);
const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const groups = computed(() => {
  const term = norm(search.value);
  const out = [];
  for (const a of articles.value.filter((x) => !term || norm(`${x.title} ${x.body} ${x.category}`).includes(term))) {
    let g = out.find((x) => x.name === a.category);
    if (!g) out.push((g = { name: a.category, items: [] }));
    g.items.push(a);
  }
  return out;
});
/** Vídeos do YouTube aparecem dentro do artigo. */
const embed = computed(() => {
  const m = current.value?.videoUrl?.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{11})/);
  return m ? `https://www.youtube-nocookie.com/embed/${m[1]}` : null;
});
onMounted(async () => {
  try {
    articles.value = (await api.get('/help')).data;
    current.value = articles.value[0] ?? null;
  } catch (e) {
    $q.notify({ type: 'negative', message: errorMessage(e) });
  } finally {
    loaded.value = true;
  }
});
</script>

<style scoped>
.article { white-space: pre-wrap; line-height: 1.6; }
.video { position: relative; padding-top: 56.25%; border-radius: 12px; overflow: hidden; }
.video iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }
</style>
