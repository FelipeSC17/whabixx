<template>
  <img v-if="src" :src="src" :width="size" :height="size" :alt="alt" class="qr" />
</template>

<script setup>
import { ref, watchEffect } from 'vue';
import QRCode from 'qrcode';

const props = defineProps({
  value: { type: String, required: true },
  size: { type: Number, default: 220 },
  alt: { type: String, default: 'QR code' },
});
const src = ref('');
watchEffect(async () => {
  src.value = props.value ? await QRCode.toDataURL(props.value, { width: props.size * 2, margin: 1, errorCorrectionLevel: 'M' }) : '';
});
</script>

<style scoped>
.qr { border-radius: 12px; background: #fff; display: block; }
</style>
