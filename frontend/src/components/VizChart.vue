<template>
  <div ref="root" class="viz-root" @mouseleave="hover = null">
    <div v-if="series.length > 1" class="legend row q-gutter-x-md q-mb-xs" role="list">
      <div v-for="(s, i) in series" :key="s" class="row items-center no-wrap" role="listitem">
        <span class="swatch" :class="type === 'line' ? 'swatch-line' : ''" :style="{ background: color(i) }" />
        <span class="text-caption">{{ labelOf(s) }}</span>
      </div>
    </div>
    <svg v-if="width > 0 && rows.length" :width="width" :height="height" role="img" :aria-label="ariaLabel" @mousemove="onMove">
      <!-- grade e eixo Y -->
      <g v-for="t in ticks" :key="t">
        <line :x1="padL" :x2="width - padR" :y1="y(t)" :y2="y(t)" class="grid" />
        <text :x="padL - 8" :y="y(t) + 4" text-anchor="end" class="axis">{{ fmtAxis(t) }}</text>
      </g>
      <line :x1="padL" :x2="width - padR" :y1="y(0)" :y2="y(0)" class="baseline" />
      <!-- eixo X -->
      <text v-for="(r, i) in rows" v-show="i % xEvery === 0" :key="'x' + i" :x="cx(i)" :y="height - 6" text-anchor="middle" class="axis">{{ clip(fmtX(r[x])) }}</text>

      <!-- barras -->
      <template v-if="type === 'bar'">
        <g v-for="(r, i) in rows" :key="'b' + i">
          <path v-for="(s, k) in series" :key="s" :d="barPath(i, k, r[s])" :fill="color(k)" :opacity="hover === null || hover === i ? 1 : 0.45" />
        </g>
      </template>

      <!-- linhas -->
      <template v-else>
        <line v-if="hover !== null" :x1="cx(hover)" :x2="cx(hover)" :y1="padT" :y2="y(0)" class="crosshair" />
        <!-- Desenha da última para a primeira: a série principal fica por cima quando os valores coincidem. -->
        <path v-for="k in drawOrder" :key="series[k]" :d="linePath(series[k])" fill="none" :stroke="color(k)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
        <template v-for="(s, k) in series" :key="'m' + s">
          <circle v-if="hover !== null" :cx="cx(hover)" :cy="y(num(rows[hover][s]))" r="4" :fill="color(k)" class="marker" />
          <circle v-else :cx="cx(rows.length - 1)" :cy="y(num(rows.at(-1)[s]))" r="4" :fill="color(k)" class="marker" />
        </template>
      </template>
    </svg>
    <div v-else-if="!rows.length" class="text-caption wb-muted q-pa-md">Sem dados no período.</div>

    <div v-if="hover !== null && rows[hover]" class="tip" :style="tipStyle">
      <div class="text-weight-bold q-mb-xs">{{ fmtX(rows[hover][x]) }}</div>
      <div v-for="(s, k) in series" :key="s" class="row items-center no-wrap q-gutter-x-sm">
        <span class="swatch" :style="{ background: color(k) }" />
        <span class="col">{{ labelOf(s) }}</span>
        <span class="text-weight-bold">{{ format(num(rows[hover][s]), s) }}</span>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

// Paleta categórica validada (ordem fixa, nunca reciclada): azul, laranja, verde-água.
const PALETTE = ['#2a78d6', '#eb6834', '#1baf7a'];

const props = defineProps({
  type: { type: String, default: 'bar' },
  rows: { type: Array, default: () => [] },
  x: { type: String, required: true },
  series: { type: Array, required: true },
  labels: { type: Object, default: () => ({}) },
  format: { type: Function, default: (v) => Number(v ?? 0).toLocaleString('pt-BR') },
  xFormat: { type: Function, default: (v) => String(v ?? '') },
  height: { type: Number, default: 240 },
});

const root = ref(null);
const width = ref(0);
const hover = ref(null);
const mouseX = ref(0);
const padL = 48;
const padR = 12;
const padT = 12;
const padB = 26;
let ro;
onMounted(() => {
  ro = new ResizeObserver(([e]) => (width.value = Math.floor(e.contentRect.width)));
  ro.observe(root.value);
});
onBeforeUnmount(() => ro?.disconnect());

const num = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? 0 : Number(v));
const color = (i) => PALETTE[i % PALETTE.length];
const labelOf = (s) => props.labels[s] ?? s;
/** Corta rótulos do eixo X que não cabem no espaço de cada barra (o nome completo fica na dica e na tabela). */
const clip = (s) => {
  const max = Math.max(3, Math.floor((band.value * xEvery.value - 6) / 6.5));
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};
const drawOrder = computed(() => props.series.map((_, k) => k).reverse());
const fmtX = (v) => props.xFormat(v);
const plotW = computed(() => Math.max(10, width.value - padL - padR));
const band = computed(() => plotW.value / Math.max(1, props.rows.length));
const cx = (i) => padL + band.value * (i + 0.5);

const maxV = computed(() => Math.max(0, ...props.rows.flatMap((r) => props.series.map((s) => num(r[s])))));
// Contagens (valores inteiros) usam marcas inteiras no eixo.
const integers = computed(() => props.rows.every((r) => props.series.every((s) => Number.isInteger(num(r[s])))));
const nice = computed(() => {
  const m = maxV.value || (integers.value ? 4 : 1);
  const raw = m / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  let step = [1, 2, 2.5, 5, 10].map((k) => k * pow).find((s) => s >= raw) ?? raw;
  if (integers.value) step = Math.max(1, Math.ceil(step));
  return { step, top: step * Math.ceil(m / step) };
});
const ticks = computed(() => {
  const out = [];
  for (let t = nice.value.step; t <= nice.value.top + 1e-9; t += nice.value.step) out.push(+t.toFixed(6));
  return out;
});
const y = (v) => padT + (1 - v / nice.value.top) * (props.height - padT - padB);
const fmtAxis = (v) => (Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : v.toLocaleString('pt-BR', { maximumFractionDigits: 1 }));
const xEvery = computed(() => Math.max(1, Math.ceil(props.rows.length / Math.max(1, plotW.value / (props.type === 'bar' ? 34 : 64)))));

/** Barra com ponta arredondada (4px) e base reta; até 24px de largura e 2px de vão entre séries. */
function barPath(i, k, v) {
  const n = props.series.length;
  const bw = Math.max(2, Math.min(24, (band.value * 0.7 - 2 * (n - 1)) / n));
  const groupW = bw * n + 2 * (n - 1);
  const x0 = cx(i) - groupW / 2 + k * (bw + 2);
  const base = y(0);
  const top = y(num(v));
  const h = base - top;
  if (h <= 0) return '';
  const r = Math.min(4, h, bw / 2);
  return `M${x0},${base}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + bw - r}Q${x0 + bw},${top} ${x0 + bw},${top + r}V${base}Z`;
}
function linePath(s) {
  return props.rows.map((r, i) => `${i ? 'L' : 'M'}${cx(i)},${y(num(r[s]))}`).join('');
}
function onMove(e) {
  const rect = e.currentTarget.getBoundingClientRect();
  mouseX.value = e.clientX - rect.left;
  const i = Math.floor((mouseX.value - padL) / band.value);
  hover.value = i >= 0 && i < props.rows.length ? i : null;
}
const tipStyle = computed(() => {
  const left = Math.min(Math.max(cx(hover.value ?? 0) + 12, 0), Math.max(0, width.value - 200));
  return { left: `${left}px`, top: `${props.series.length > 1 ? 28 : 4}px` };
});
const ariaLabel = computed(() => {
  const total = props.series.map((s) => `${labelOf(s)}: ${props.format(props.rows.reduce((a, r) => a + num(r[s]), 0), s)} no total`).join('; ');
  return `Gráfico com ${props.rows.length} pontos. ${total}`;
});
</script>

<style scoped>
.viz-root { position: relative; width: 100%; }
.grid { stroke: #ecebf2; stroke-width: 1; }
.baseline { stroke: #c9c6d6; stroke-width: 1; }
.axis { fill: #6b6880; font-size: 11px; }
.crosshair { stroke: #9a97ad; stroke-width: 1; stroke-dasharray: 3 3; }
.marker { stroke: #fff; stroke-width: 2; }
.swatch { width: 10px; height: 10px; border-radius: 3px; display: inline-block; margin-right: 6px; flex: none; }
.swatch-line { height: 3px; border-radius: 2px; width: 14px; }
.tip { position: absolute; pointer-events: none; background: #fff; border: 1px solid #e4e1ef; border-radius: 10px; padding: 8px 10px; font-size: 12px; min-width: 170px; box-shadow: 0 6px 20px rgba(40, 30, 90, 0.12); color: #1d1b26; z-index: 2; }
</style>
