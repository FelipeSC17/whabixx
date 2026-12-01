// Formatação dos valores dos relatórios por tipo de coluna.
import { money } from './dates';

export function fmtDuration(sec) {
  if (sec === null || sec === undefined) return '—';
  const s = Math.round(Number(sec));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${String(m % 60).padStart(2, '0')}min`;
  return `${Math.floor(h / 24)} dias`;
}

export const fmtDay = (d) => {
  if (!d) return '—';
  const [, m, day] = String(d).slice(0, 10).split('-');
  return `${day}/${m}`;
};

export function fmtValue(v, type) {
  if (v === null || v === undefined || v === '') return '—';
  switch (type) {
    case 'number': return Number(v).toLocaleString('pt-BR');
    case 'money': return money(v);
    case 'percent': return `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
    case 'duration': return fmtDuration(v);
    case 'rating': return Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    case 'date': return fmtDay(v);
    case 'datetime': return new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    default: return String(v);
  }
}

/** Gera e baixa um CSV (separador ;, compatível com Excel em português). */
export function downloadCsv(filename, columns, rows) {
  const esc = (s) => {
    const t = String(s ?? '');
    return /[";\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const raw = (v, type) => {
    if (v === null || v === undefined) return '';
    if (type === 'date' || type === 'datetime') return fmtValue(v, type);
    if (type === 'duration') return fmtDuration(v);
    if (typeof v === 'number') return String(v).replace('.', ',');
    return v;
  };
  const lines = [columns.map((c) => esc(c.label)).join(';'), ...rows.map((r) => columns.map((c) => esc(raw(r[c.key], c.type))).join(';'))];
  const blob = new Blob([`﻿${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Endereço do contato para exibir: +55... no WhatsApp; nome do canal nos outros. */
export function fmtAddress(number) {
  const n = String(number ?? '');
  if (n.startsWith('tg:')) return 'Telegram';
  if (n.startsWith('web:')) return 'Chat do site';
  if (n.startsWith('ig:')) return 'Instagram';
  if (n.startsWith('fb:')) return 'Messenger';
  if (n.startsWith('em:')) return n.slice(3);
  return n ? `+${n}` : '';
}
/** Ícone do canal pelo endereço do contato. */
export const channelIcon = (number) => {
  const n = String(number ?? '');
  return n.startsWith('tg:') ? 'send' : n.startsWith('web:') ? 'language' : n.startsWith('ig:') ? 'photo_camera' : n.startsWith('fb:') ? 'facebook' : n.startsWith('em:') ? 'mail' : 'smartphone';
};
