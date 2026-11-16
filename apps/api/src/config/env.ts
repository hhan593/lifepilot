import { z } from 'zod';

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET 至少 16 位'),
  JWT_EXPIRES_IN: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  PORT: z.coerce.number().int().default(4000),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  VAPID_PUBLIC_KEY: z.string().optional().default(''),
  VAPID_PRIVATE_KEY: z.string().optional().default(''),
  VAPID_SUBJECT: z.string().default('mailto:dev@lifepilot.app'),
  OPEN_METEO_BASE_URL: z.string().default('https://api.open-meteo.com/v1'),
  GEOCODING_BASE_URL: z.string().default('https://geocoding-api.open-meteo.com/v1'),
  // 本地 LLM（Ollama / 任意 OpenAI 兼容服务）：默认关闭，开启后才暴露周报润色能力
  LLM_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  LLM_PROVIDER: z.enum(['ollama', 'openai-compatible']).default('ollama'),
  // ollama: http://127.0.0.1:11434（拼 /api/chat）；openai-compatible: https://api.example.com（自动拼 /v1/chat/completions）
  LLM_BASE_URL: z.string().default('http://127.0.0.1:11434'),
  LLM_MODEL: z.string().default('qwen3:8b'),
  LLM_API_KEY: z.string().default('ollama'),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(120000),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    throw new Error(`环境变量校验失败:\n${parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n')}`);
  }
  return parsed.data;
}
