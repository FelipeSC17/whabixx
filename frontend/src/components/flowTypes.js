// Tipos de etapa do chatbot (rótulo, ícone e cor usados nos editores).
export const typeInfo = {
  message: { label: 'Mensagem', icon: 'chat', color: 'primary', hex: '#6d4df2' },
  menu: { label: 'Menu de opções', icon: 'list', color: 'teal', hex: '#009688' },
  transfer: { label: 'Transferir', icon: 'support_agent', color: 'orange-8', hex: '#ef6c00' },
  close: { label: 'Encerrar', icon: 'task_alt', color: 'grey-7', hex: '#616161' },
};
export const typeOptions = Object.entries(typeInfo).map(([value, t]) => ({ value, label: t.label }));
