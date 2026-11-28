import path from 'node:path';
import { z } from 'zod';

export const ROOT = path.resolve(import.meta.dirname, '../../..');

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().default('127.0.0.1'),
    PORT: z.coerce.number().int().positive().default(8787),
    PUBLIC_ORIGIN: z.url().default('http://localhost:5173'),
    DATA_DIR: z.string().default('data'),
    VAULT_DIR: z.string().default('dev-vault'),
    WEB_DIST: z.string().optional(),
    GOOGLE_CLIENT_ID: z.string().min(1).optional(),
    GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
    // 32 bytes em base64 (openssl rand -base64 32): cifra os tokens do Google no disco.
    GOOGLE_TOKEN_KEY: z.string().min(1).optional(),
    // Só para testes: aponta OAuth e Calendar API para um Google falso.
    GOOGLE_BASE_URL: z.url().optional(),
  })
  .refine((env) => !(env.NODE_ENV === 'production' && env.GOOGLE_BASE_URL), {
    message: 'GOOGLE_BASE_URL é só para testes; remova-o em produção',
    path: ['GOOGLE_BASE_URL'],
  });

export type Config = z.infer<typeof EnvSchema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = EnvSchema.parse(env);
  const abs = (p: string) => path.resolve(ROOT, p);
  return {
    ...parsed,
    DATA_DIR: abs(parsed.DATA_DIR),
    VAULT_DIR: abs(parsed.VAULT_DIR),
    WEB_DIST: parsed.WEB_DIST ? abs(parsed.WEB_DIST) : undefined,
  };
}
