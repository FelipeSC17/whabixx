<template>
  <div class="canvas-wrap">
    <VueFlow
      :nodes="vfNodes"
      :edges="vfEdges"
      :default-viewport="{ zoom: 0.9 }"
      :min-zoom="0.3"
      :max-zoom="1.6"
      fit-view-on-init
      @node-drag-stop="onDragStop"
      @node-click="(e) => $emit('select', e.node.id)"
      @connect="onConnect"
      @edge-click="onEdgeClick"
      @pane-click="$emit('select', null)"
    >
      <Background pattern-color="#d7d9e6" :gap="18" />
      <Controls position="bottom-left" />

      <template #node-step="{ data, id }">
        <div class="step" :class="{ selected: id === selectedId }" :style="{ borderColor: data.info.hex }">
          <Handle type="target" :position="Position.Left" />
          <div class="step-head" :style="{ background: data.info.hex }">
            <q-icon :name="data.info.icon" size="16px" />
            <span class="ellipsis">{{ id }}</span>
            <q-icon v-if="data.isStart" name="flag" size="16px" class="q-ml-auto"><q-tooltip>Início</q-tooltip></q-icon>
          </div>
          <div class="step-body">{{ data.text || data.info.label }}</div>
          <template v-if="data.type === 'menu'">
            <div v-for="o in data.options" :key="o.key" class="opt">
              <span><b>{{ o.key }}</b> {{ o.label || '…' }}</span>
              <Handle :id="`opt:${o.key}`" type="source" :position="Position.Right" />
            </div>
          </template>
          <Handle v-else-if="data.type === 'message'" id="next" type="source" :position="Position.Right" />
        </div>
      </template>
    </VueFlow>
    <div class="hint text-caption">Arraste as caixas • puxe da bolinha da direita até outra caixa para ligar • clique numa seta para desligar</div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { VueFlow, Handle, Position } from '@vue-flow/core';
import { Background } from '@vue-flow/background';
import { Controls } from '@vue-flow/controls';
import '@vue-flow/core/dist/style.css';
import '@vue-flow/core/dist/theme-default.css';
import '@vue-flow/controls/dist/style.css';
import { typeInfo } from './flowTypes';

const props = defineProps({
  nodes: { type: Array, required: true },
  startNodeId: { type: String, default: '' },
  selectedId: { type: String, default: null },
});
defineEmits(['select']);

/** Posição automática para etapas ainda sem posição (colunas pela ordem). */
function autoPos(i) {
  return { x: 40 + (i % 4) * 300, y: 40 + Math.floor(i / 4) * 260 };
}

const vfNodes = computed(() =>
  props.nodes.map((n, i) => {
    if (!n.pos) n.pos = autoPos(i);
    return {
      id: n.id,
      type: 'step',
      position: { ...n.pos },
      data: { type: n.type, text: n.text, options: n.options || [], isStart: n.id === props.startNodeId, info: typeInfo[n.type] },
    };
  }),
);

const vfEdges = computed(() => {
  const ids = new Set(props.nodes.map((n) => n.id));
  const edges = [];
  for (const n of props.nodes) {
    if (n.type === 'message' && n.next && ids.has(n.next)) {
      edges.push({ id: `${n.id}->next`, source: n.id, sourceHandle: 'next', target: n.next, animated: true });
    }
    if (n.type === 'menu') {
      for (const o of n.options || []) {
        if (o.next && ids.has(o.next)) {
          edges.push({ id: `${n.id}->opt:${o.key}`, source: n.id, sourceHandle: `opt:${o.key}`, target: o.next, label: o.key });
        }
      }
    }
  }
  return edges;
});

const byId = (id) => props.nodes.find((n) => n.id === id);

function onDragStop({ node }) {
  const n = byId(node.id);
  if (n) n.pos = { x: Math.round(node.position.x), y: Math.round(node.position.y) };
}

/** Ligar uma saída a uma etapa define o "depois, ir para" (ou o destino da opção). */
function onConnect({ source, sourceHandle, target }) {
  const n = byId(source);
  if (!n || !byId(target)) return;
  if (sourceHandle === 'next' && n.type === 'message') n.next = target;
  else if (sourceHandle?.startsWith('opt:') && n.type === 'menu') {
    const o = n.options.find((x) => `opt:${x.key}` === sourceHandle);
    if (o) o.next = target;
  }
}

function onEdgeClick({ edge }) {
  const n = byId(edge.source);
  if (!n) return;
  if (edge.sourceHandle === 'next') n.next = null;
  else {
    const o = (n.options || []).find((x) => `opt:${x.key}` === edge.sourceHandle);
    if (o) o.next = null;
  }
}
</script>

<style scoped>
.canvas-wrap { position: relative; height: 100%; min-height: 480px; background: #f7f7fc; border-radius: 14px; border: 1px solid #e6e8f0; overflow: hidden; }
.step { width: 230px; background: #fff; border: 2px solid; border-radius: 12px; box-shadow: 0 4px 14px rgba(24, 33, 52, 0.08); font-size: 12px; position: relative; }
.step.selected { box-shadow: 0 0 0 3px rgba(109, 77, 242, 0.35), 0 6px 18px rgba(24, 33, 52, 0.12); }
.step-head { color: #fff; display: flex; align-items: center; gap: 6px; padding: 6px 10px; border-radius: 9px 9px 0 0; font-weight: 700; }
.step-body { padding: 8px 10px; color: #3a4257; max-height: 64px; overflow: hidden; white-space: pre-wrap; }
.opt { position: relative; padding: 5px 18px 5px 10px; border-top: 1px dashed #e6e8f0; color: #3a4257; }
.hint { position: absolute; top: 8px; left: 50%; transform: translateX(-50%); background: rgba(255, 255, 255, 0.9); padding: 3px 10px; border-radius: 10px; color: #6b7590; pointer-events: none; }
</style>
