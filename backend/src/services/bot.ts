import { z } from 'zod';

/**
 * Formato de um fluxo de chatbot.
 * - message: envia um texto e segue para `next` (ou termina, deixando a conversa para um humano)
 * - menu: envia o texto + opções numeradas e espera a resposta do cliente
 * - transfer: passa para uma fila/atendente (o bot para aqui)
 * - close: envia um texto opcional e encerra o atendimento
 */
const id = z.string().trim().min(1).max(40);
const text = z.string().trim().min(1).max(4096);
/** Posição da caixa no editor visual (só visual). */
const pos = z.object({ x: z.number().finite(), y: z.number().finite() }).optional();

export const nodeSchema = z.discriminatedUnion('type', [
  z.object({ id, pos, type: z.literal('message'), text, next: id.nullable().optional() }),
  z.object({
    id,
    pos,
    type: z.literal('menu'),
    text,
    options: z
      .array(z.object({ key: z.string().trim().min(1).max(10), label: z.string().trim().min(1).max(80), next: id }))
      .min(1)
      .max(20),
  }),
  z.object({
    id,
    pos,
    type: z.literal('transfer'),
    text: text.optional(),
    queueId: z.number().int().positive().nullable().optional(),
    userId: z.number().int().positive().nullable().optional(),
  }),
  z.object({ id, pos, type: z.literal('close'), text: text.optional() }),
]);
export type BotNode = z.infer<typeof nodeSchema>;

export const flowSchema = z.object({
  name: z.string().trim().min(1).max(80),
  isActive: z.boolean().default(true),
  startNodeId: id,
  nodes: z.array(nodeSchema).min(1).max(200),
});

/** Erros de ligação do fluxo (destinos inexistentes, ids/opções repetidos). Vazio = ok. */
export function flowErrors(flow: { startNodeId: string; nodes: BotNode[] }): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const n of flow.nodes) {
    if (ids.has(n.id)) errors.push(`Etapa "${n.id}" está repetida`);
    ids.add(n.id);
  }
  if (!ids.has(flow.startNodeId)) errors.push(`Etapa inicial "${flow.startNodeId}" não existe`);
  for (const n of flow.nodes) {
    if (n.type === 'message' && n.next && !ids.has(n.next)) errors.push(`"${n.id}" aponta para "${n.next}", que não existe`);
    if (n.type === 'menu') {
      const keys = new Set<string>();
      for (const o of n.options) {
        if (keys.has(normalize(o.key))) errors.push(`Menu "${n.id}" tem a opção "${o.key}" repetida`);
        keys.add(normalize(o.key));
        if (!ids.has(o.next)) errors.push(`Opção "${o.key}" de "${n.id}" aponta para "${o.next}", que não existe`);
      }
    }
  }
  return errors;
}

/** Minúsculas, sem acento e sem espaços nas pontas. */
export const normalize = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

export const formatMenu = (node: Extract<BotNode, { type: 'menu' }>) =>
  `${node.text}\n\n${node.options.map((o) => `${o.key} - ${o.label}`).join('\n')}`;

export function matchOption(node: Extract<BotNode, { type: 'menu' }>, reply: string) {
  const r = normalize(reply);
  return node.options.find((o) => normalize(o.key) === r || normalize(o.label) === r) ?? null;
}

export const MAX_INVALID = 3;
export const INVALID_TEXT = 'Opção inválida. Responda com o número de uma das opções:';
export const HANDOFF_TEXT = 'Não consegui entender. Vou te transferir para um atendente, aguarde um momento. 🙂';
