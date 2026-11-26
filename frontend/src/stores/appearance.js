import { reactive } from 'vue';
import { Dark, setCssVar } from 'quasar';

// Preferências visuais de cada pessoa neste computador (não afetam a equipe).
const KEY = 'whabixx.appearance';
const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    return {};
  }
})();

export const appearance = reactive({
  /** light | dark | auto (segue o sistema) */
  mode: saved.mode || 'light',
  /** Cor de destaque própria; vazio = cor da marca. */
  color: saved.color || '',
  /** Menu lateral mais compacto. */
  compact: !!saved.compact,
});

let brandColor = '#6d4df2';
export function setBrandColor(c) {
  brandColor = c || brandColor;
  applyAppearance();
}

export function applyAppearance() {
  Dark.set(appearance.mode === 'auto' ? 'auto' : appearance.mode === 'dark');
  setCssVar('primary', appearance.color || brandColor);
  document.body.classList.toggle('wb-compact', appearance.compact);
}

export function saveAppearance(patch) {
  Object.assign(appearance, patch);
  localStorage.setItem(KEY, JSON.stringify({ mode: appearance.mode, color: appearance.color, compact: appearance.compact }));
  applyAppearance();
}
