// Utilitários de data para os formulários (input datetime-local trabalha em horário local, sem fuso).

const pad = (n) => String(n).padStart(2, '0');

/** Date → "YYYY-MM-DDTHH:MM" no horário local do navegador. */
export function toLocalInput(d) {
  if (!d) return '';
  const x = new Date(d);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`;
}

/** "YYYY-MM-DDTHH:MM" local → ISO (ou null). */
export const fromLocalInput = (s) => (s ? new Date(s).toISOString() : null);

/** Data local de hoje "YYYY-MM-DD". */
export function todayStr(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const fmtDateTime = (d) => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
export const fmtTime = (d) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
export const fmtDayLong = (d) => new Date(d).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });

/** "YYYY-MM-DD" → Date à meia-noite local. */
export function parseDay(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export const money = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Rótulos e cores das situações de agendamento. */
export const apptStatus = {
  SCHEDULED: { label: 'Agendado', color: 'grey-7', icon: 'event' },
  CONFIRMED: { label: 'Confirmado', color: 'primary', icon: 'event_available' },
  CHECKED_IN: { label: 'Chegou', color: 'teal', icon: 'how_to_reg' },
  DONE: { label: 'Atendido', color: 'positive', icon: 'task_alt' },
  NO_SHOW: { label: 'Faltou', color: 'warning', icon: 'person_off' },
  CANCELED: { label: 'Cancelado', color: 'negative', icon: 'event_busy' },
};
