<template>
  <q-select
    :model-value="modelValue"
    :options="options"
    emit-value
    map-options
    use-input
    clearable
    input-debounce="300"
    outlined
    :dense="dense"
    :label="label"
    @filter="search"
    @update:model-value="(v) => emit('update:modelValue', v ?? null)"
  >
    <template #no-option>
      <q-item><q-item-section class="wb-muted">Nenhum contato encontrado</q-item-section></q-item>
    </template>
  </q-select>
</template>

<script setup>
import { ref, watch } from 'vue';
import { api } from '@/api';
import { fmtAddress } from '@/utils/format';

const props = defineProps({
  modelValue: { type: Number, default: null },
  /** Contato já escolhido ({id,name,number}) para mostrar o nome antes de qualquer busca. */
  initial: { type: Object, default: null },
  label: { type: String, default: 'Contato (digite para buscar)' },
  dense: Boolean,
});
const emit = defineEmits(['update:modelValue']);
const opt = (c) => ({ value: c.id, label: `${c.name} (${fmtAddress(c.number)})` });
const options = ref(props.initial ? [opt(props.initial)] : []);
watch(
  () => props.initial,
  (c) => {
    if (c && !options.value.some((o) => o.value === c.id)) options.value = [opt(c), ...options.value];
  },
);

async function search(val, update) {
  try {
    const { data } = await api.get('/contacts', { params: { search: val || undefined, pageSize: 20 } });
    update(() => {
      options.value = data.items.map(opt);
      if (props.initial && !options.value.some((o) => o.value === props.initial.id)) options.value.unshift(opt(props.initial));
    });
  } catch {
    update(() => {});
  }
}
</script>
