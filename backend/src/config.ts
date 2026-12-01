import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3100),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET precisa ter pelo menos 32 caracteres'),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_DAYS: z.coerce.number().default(30),
  FRONTEND_URL: z.string().default('http://localhost:5173'),
  APP_ENCRYPTION_KEY: z.string().regex(/^[0-9a-f]{64}$/i, 'APP_ENCRYPTION_KEY: 64 caracteres hexadecimais'),
  /** Endereço do backend visto pelos motores (WuzAPI/Evolution) para enviar webhooks. */
  PUBLIC_API_URL: z.string().url().default('http://localhost:3100'),
  /** Só para testes: troca o endereço da API do Asaas. */
  ASAAS_BASE_URL: z.string().url().optional(),
  /** Só para testes: troca o endereço da API do Telegram. */
  TELEGRAM_API_URL: z.string().url().optional(),
  /** Só para testes: troca o endereço da Graph API da Meta. */
  META_GRAPH_URL: z.string().url().optional(),
  /** Só para testes: endereços das APIs de SMS. */
  TWILIO_API_URL: z.string().url().optional(),
  ZENVIA_API_URL: z.string().url().optional(),
  SIGNUP_ENABLED: z
    .string()
    .default('true')
    .transform((v) => v === 'true'),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuração inválida: ${issues}`);
  }
  return parsed.data;
}
