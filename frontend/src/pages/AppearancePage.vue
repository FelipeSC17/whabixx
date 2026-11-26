<template>
  <q-page padding>
    <div class="q-mb-md">
      <h2 class="wb-page-title">Aparência</h2>
      <div class="wb-muted">Deixe o painel do seu jeito. Vale só para você, neste computador.</div>
    </div>

    <q-card class="wb-card q-mb-md" style="max-width: 760px">
      <q-card-section>
        <div class="text-subtitle1 text-weight-medium q-mb-sm">Tema</div>
        <div class="row q-col-gutter-md">
          <div v-for="m in modes" :key="m.value" class="col-12 col-sm-4">
            <button type="button" class="mode-opt full-width" :class="{ active: appearance.mode === m.value }" @click="saveAppearance({ mode: m.value })">
              <div class="mode-preview" :class="m.value" aria-hidden="true"><span /><span /><span /></div>
              <div class="row items-center q-mt-sm"><q-icon :name="m.icon" class="q-mr-xs" />{{ m.label }}</div>
            </button>
          </div>
        </div>
      </q-card-section>
    </q-card>

    <q-card class="wb-card q-mb-md" style="max-width: 760px">
      <q-card-section>
        <div class="text-subtitle1 text-weight-medium">Cor de destaque</div>
        <div class="text-caption wb-muted q-mb-md">Botões, menu selecionado e destaques. “Padrão” usa a cor da marca.</div>
        <div class="row items-center q-gutter-sm">
          <button
            type="button"
            class="swatch default"
            :class="{ active: !appearance.color }"
            aria-label="Cor padrão da marca"
            @click="saveAppearance({ color: '' })"
          >Padrão</button>
          <button
            v-for="c in colors"
            :key="c.hex"
            type="button"
            class="swatch"
            :class="{ active: appearance.color === c.hex }"
            :style="{ background: c.hex }"
            :aria-label="c.name"
            @click="saveAppearance({ color: c.hex })"
          ><q-tooltip>{{ c.name }}</q-tooltip></button>
          <input type="color" class="picker" :value="appearance.color || '#6d4df2'" aria-label="Escolher outra cor" @change="(e) => saveAppearance({ color: e.target.value })" />
        </div>
      </q-card-section>
    </q-card>

    <q-card class="wb-card" style="max-width: 760px">
      <q-card-section class="row items-center no-wrap">
        <div class="col">
          <div class="text-subtitle1 text-weight-medium">Menu compacto</div>
          <div class="text-caption wb-muted">Itens do menu lateral mais juntos, para ver tudo sem rolar.</div>
        </div>
        <q-toggle :model-value="appearance.compact" @update:model-value="(v) => saveAppearance({ compact: v })" />
      </q-card-section>
    </q-card>
  </q-page>
</template>

<script setup>
import { appearance, saveAppearance } from '@/stores/appearance';

const modes = [
  { value: 'light', label: 'Claro', icon: 'light_mode' },
  { value: 'dark', label: 'Escuro', icon: 'dark_mode' },
  { value: 'auto', label: 'Automático (do sistema)', icon: 'contrast' },
];
const colors = [
  { name: 'Roxo', hex: '#6d4df2' },
  { name: 'Azul', hex: '#2a6fdb' },
  { name: 'Verde-água', hex: '#0f9b8e' },
  { name: 'Verde', hex: '#2e8b3d' },
  { name: 'Laranja', hex: '#d9622b' },
  { name: 'Rosa', hex: '#c2417a' },
  { name: 'Grafite', hex: '#3d4556' },
];
</script>

<style scoped>
.mode-opt { border: 1px solid rgba(120, 110, 160, 0.3); border-radius: 14px; padding: 12px; background: transparent; color: inherit; font: inherit; cursor: pointer; text-align: left; transition: border-color 0.15s, box-shadow 0.15s; }
.mode-opt:hover, .mode-opt:focus-visible { border-color: var(--q-primary); outline: none; }
.mode-opt.active { border-color: var(--q-primary); box-shadow: 0 0 0 1px var(--q-primary); }
.mode-preview { height: 64px; border-radius: 10px; display: grid; grid-template-columns: 30% 1fr; grid-template-rows: 1fr 1fr; gap: 4px; padding: 6px; }
.mode-preview span { border-radius: 4px; }
.mode-preview span:first-child { grid-row: span 2; }
.mode-preview.light { background: #eef0f7; }
.mode-preview.light span { background: #fff; }
.mode-preview.dark { background: #15161d; }
.mode-preview.dark span { background: #262833; }
.mode-preview.auto { background: linear-gradient(135deg, #eef0f7 50%, #15161d 50%); }
.mode-preview.auto span { background: rgba(128, 128, 140, 0.45); }
.swatch { width: 38px; height: 38px; border-radius: 50%; border: 2px solid transparent; cursor: pointer; box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.6); }
.swatch.default { width: auto; border-radius: 19px; padding: 0 12px; background: transparent; border-color: rgba(120, 110, 160, 0.35); color: inherit; font: inherit; font-size: 13px; }
.swatch.active { border-color: currentColor; outline: 2px solid var(--q-primary); outline-offset: 2px; }
.swatch:focus-visible { outline: 2px solid var(--q-primary); outline-offset: 2px; }
.picker { width: 38px; height: 38px; border: none; background: none; padding: 0; cursor: pointer; }
</style>
