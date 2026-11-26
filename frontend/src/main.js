import { createApp } from 'vue';
import { createPinia } from 'pinia';
import { Quasar, Notify, Dialog, Loading } from 'quasar';
import quasarLang from 'quasar/lang/pt-BR';
import '@fontsource-variable/onest';
import '@quasar/extras/material-icons/material-icons.css';
import 'quasar/src/css/index.sass';
import './css/app.scss';
import App from './App.vue';
import { router } from './router';
import { applyAppearance } from './stores/appearance';

createApp(App)
  .use(createPinia())
  .use(Quasar, { plugins: { Notify, Dialog, Loading }, lang: quasarLang })
  .use(router)
  .mount('#app');

// Tema e cor escolhidos pela pessoa (Aparência).
applyAppearance();
