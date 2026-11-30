<template>
  <q-page padding>
    <div class="row items-start q-mb-lg q-col-gutter-sm">
      <div class="col-12 col-md">
        <div class="row items-center no-wrap">
          <q-icon :name="hub?.icon" size="26px" color="primary" class="q-mr-sm" />
          <h2 class="wb-page-title q-my-none">{{ hub?.label }}</h2>
        </div>
        <div class="wb-muted q-mt-xs">{{ hub?.desc }}</div>
      </div>
      <div class="col-12 col-md-auto">
        <q-input v-model="search" outlined dense clearable :placeholder="`Pesquisar em ${hub?.label?.toLowerCase()}`" style="min-width: 280px">
          <template #prepend><q-icon name="search" /></template>
        </q-input>
      </div>
    </div>

    <div class="row q-col-gutter-md">
      <div v-for="i in items" :key="i.path" class="col-12 col-sm-6 col-lg-4 col-xl-3">
        <q-card
          class="hub-card full-height"
          :class="{ soon: !available(i) }"
          tabindex="0"
          role="link"
          :aria-label="i.label"
          @click="open(i)"
          @keyup.enter="open(i)"
        >
          <q-card-section class="row no-wrap items-start">
            <div class="hub-icon q-mr-md"><q-icon :name="i.icon" size="26px" /></div>
            <div class="col">
              <div class="text-subtitle1 text-weight-bold">{{ i.label }}</div>
              <div class="text-caption wb-muted desc">{{ i.desc }}</div>
              <q-badge v-if="!available(i)" outline color="grey-7" class="q-mt-xs" :label="`Chega na Etapa ${i.stage}`" />
              <q-badge v-if="i.hub" color="grey-3" text-color="grey-9" class="q-mt-xs" :label="`${countOf(i)} ${countOf(i) === 1 ? 'item' : 'itens'}`" />
            </div>
          </q-card-section>
        </q-card>
      </div>
    </div>
    <div v-if="!items.length" class="text-center q-pa-xl wb-muted">Nada encontrado.</div>
  </q-page>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { childrenOf, hubs } from '@/menu';
import { useAuth } from '@/stores/auth';

const props = defineProps({ hubPath: { type: String, required: true } });
const router = useRouter();
const auth = useAuth();
const search = ref('');
const hub = computed(() => hubs.find((h) => h.path === props.hubPath));
const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const available = (i) => !!(i.page || i.redirect || i.hub);
const countOf = (i) => childrenOf(i.path).filter((x) => !x.role || auth.can(x.role)).length;
const items = computed(() => {
  const term = norm(search.value);
  return childrenOf(props.hubPath).filter(
    (i) => (!i.role || auth.can(i.role)) && !(i.hideForSuper && auth.isSuper) && (!term || norm(`${i.label} ${i.desc}`).includes(term)),
  );
});
function open(i) {
  router.push(i.redirect || i.path);
}
</script>

<style scoped>
.hub-card { border-radius: 16px; cursor: pointer; box-shadow: 0 2px 14px rgba(40, 30, 90, 0.07); transition: transform 0.15s, box-shadow 0.15s; }
.hub-card:hover, .hub-card:focus-visible { transform: translateY(-2px); box-shadow: 0 8px 24px rgba(40, 30, 90, 0.13); outline: none; }
.hub-card.soon { opacity: 0.72; }
.hub-icon { width: 52px; height: 52px; border-radius: 14px; display: flex; align-items: center; justify-content: center; color: var(--q-primary); background: color-mix(in srgb, var(--q-primary) 11%, transparent); flex: none; }
.desc { display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
</style>
