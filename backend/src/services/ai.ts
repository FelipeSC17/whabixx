import Anthropic from '@anthropic-ai/sdk';
import type { PrismaClient } from '@prisma/client';
import type { Cipher } from '../crypto.js';
import { badRequest } from '../errors.js';

export const AI_MODEL = 'claude-opus-5-5';

export interface SuggestInput {
  companyName: string;
  articles: { title: string; content: string }[];
  /** Conversa recente, da mais antiga para a mais nova. */
  history: { fromMe: boolean; body: string }[];
}

/** Cliente de IA usado pelo Whabixx (trocável nos testes). */
export interface AiClient {
  suggestReply(input: SuggestInput): Promise<string>;
}

const KEY = 'ai.anthropic.apiKey';

export async function hasAiKey(prisma: PrismaClient) {
  return !!(await prisma.systemSetting.findUnique({ where: { key: KEY } }));
}
export async function saveAiKey(prisma: PrismaClient, cipher: Cipher, apiKey: string | null) {
  if (!apiKey) {
    await prisma.systemSetting.deleteMany({ where: { key: KEY } });
    return;
  }
  const value = cipher.encrypt(apiKey);
  await prisma.systemSetting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}

/** Monta o cliente com a chave da plataforma (configurada pelo super admin). */
export async function makeAiClient(prisma: PrismaClient, cipher: Cipher): Promise<AiClient> {
  const row = await prisma.systemSetting.findUnique({ where: { key: KEY } });
  if (!row) throw badRequest('AI_NOT_CONFIGURED', 'A IA ainda não foi configurada pelo administrador da plataforma');
  const client = new Anthropic({ apiKey: cipher.decrypt(row.value) });

  return {
    async suggestReply({ companyName, articles, history }) {
      // Parte fixa (instruções + base de conhecimento) primeiro, em cache; a conversa vem depois.
      const kb = articles.length
        ? articles.map((a) => `## ${a.title}\n${a.content}`).join('\n\n')
        : '(A empresa ainda não cadastrou artigos na base de conhecimento.)';
      const system = `Você ajuda um atendente da empresa "${companyName}" a responder clientes no WhatsApp.
Escreva SOMENTE o texto da próxima resposta do atendente, em português do Brasil, curto e cordial, pronto para enviar.
Use apenas as informações da base de conhecimento abaixo e da conversa. Se a resposta não estiver lá, não invente: sugira que o atendente confirme a informação ou pergunte o que falta ao cliente.

# Base de conhecimento
${kb}`;
      const transcript = history.map((m) => `${m.fromMe ? 'Atendente' : 'Cliente'}: ${m.body}`).join('\n');

      const response = await client.beta.messages.create({
        model: AI_MODEL,
        max_tokens: 4000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low' },
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: `Conversa até agora:\n${transcript}\n\nSugira a próxima resposta do atendente.` }],
      });
      if (response.stop_reason === 'refusal') {
        throw badRequest('AI_REFUSED', 'A IA não pôde sugerir uma resposta para esta conversa');
      }
      const text = response.content
        .flatMap((b) => (b.type === 'text' ? [b.text] : []))
        .join('')
        .trim();
      if (!text) throw badRequest('AI_EMPTY', 'A IA não retornou sugestão');
      return text;
    },
  };
}
