import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { quasar, transformAssetUrls } from '@quasar/vite-plugin';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [
    vue({ template: { transformAssetUrls } }),
    quasar({ sassVariables: fileURLToPath(new URL('./src/css/quasar-variables.sass', import.meta.url)) }),
  ],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5173,
    proxy: {
      // Em desenvolvimento, /api vai para o backend local.
      '/api': { target: 'http://127.0.0.1:3100', rewrite: (p) => p.replace(/^\/api/, '') },
      // Tempo real (Socket.IO)
      '/socket.io': { target: 'http://127.0.0.1:3100', ws: true },
    },
  },
});
