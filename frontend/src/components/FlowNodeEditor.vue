<template>
  <q-card class="wb-card">
    <q-card-section class="row items-center no-wrap q-pb-none">
      <q-avatar size="32px" :color="typeInfo[node.type].color" text-color="white" :icon="typeInfo[node.type].icon" />
      <q-input :model-value="node.id" dense borderless class="q-ml-sm col" :input-style="{ fontWeight: 700 }"
        aria-label="Nome da etapa" @update:model-value="(v) => $emit('rename', node, v)" />
      <q-chip v-if="isStart" dense color="green-1" text-color="positive" icon="flag">Início</q-chip>
      <q-btn v-else flat dense no-caps size="sm" icon="flag" label="Tornar início" @click="$emit('make-start', node)" />
      <q-select v-model="node.type" :options="typeOptions" emit-value map-options dense outlined style="width: 170px"
        @update:model-value="() => $emit('type-changed', node)" />
      <q-btn flat round dense icon="delete" color="negative" class="q-ml-xs" aria-label="Remover etapa" @click="$emit('remove', node)" />
    </q-card-section>

    <q-card-section class="q-gutter-md">
      <q-input v-if="node.type === 'message' || node.type === 'menu'" v-model="node.text" type="textarea" autogrow outlined
        :label="node.type === 'menu' ? 'Pergunta do menu' : 'Mensagem'" />
      <q-input v-else v-model="node.text" type="textarea" autogrow outlined label="Mensagem antes (opcional)" />

      <q-select v-if="node.type === 'message'" v-model="node.next" :options="nextOptions(node)" emit-value map-options outlined
        label="Depois, ir para" />

      <template v-if="node.type === 'menu'">
        <div class="text-caption wb-muted">Opções (o cliente responde com o número ou o nome)</div>
        <div v-for="(o, j) in node.options" :key="j" class="row q-col-gutter-sm items-center">
          <q-input v-model="o.key" dense outlined class="col-2" label="Nº" />
          <q-input v-model="o.label" dense outlined class="col" label="Texto da opção" />
          <q-select v-model="o.next" :options="nextOptions(node, false)" emit-value map-options dense outlined class="col-4" label="Vai para" />
          <div class="col-auto"><q-btn flat round dense icon="remove_circle_outline" aria-label="Remover opção" @click="node.options.splice(j, 1)" /></div>
        </div>
        <q-btn flat dense no-caps icon="add" color="primary" label="Adicionar opção"
          @click="node.options.push({ key: String(node.options.length + 1), label: '', next: null })" />
      </template>

      <div v-if="node.type === 'transfer'" class="row q-col-gutter-md">
        <q-select v-model="node.queueId" :options="queueOptions" emit-value map-options clearable outlined class="col-12 col-md-6" label="Fila" />
        <q-select v-model="node.userId" :options="userOptions" emit-value map-options clearable outlined class="col-12 col-md-6"
          label="Atendente (opcional)" hint="Sem atendente, a conversa espera na fila" />
      </div>
    </q-card-section>
  </q-card>
</template>

<script setup>
import { typeInfo, typeOptions } from './flowTypes';

defineProps({
  node: { type: Object, required: true },
  isStart: { type: Boolean, default: false },
  nextOptions: { type: Function, required: true },
  queueOptions: { type: Array, default: () => [] },
  userOptions: { type: Array, default: () => [] },
});
defineEmits(['rename', 'remove', 'type-changed', 'make-start']);
</script>
