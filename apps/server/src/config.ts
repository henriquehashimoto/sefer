import path from 'node:path';
import { z } from 'zod';

export const ROOT = path.resolve(import.meta.dirname, '../../..');

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().positive().default(8787),
  PUBLIC_ORIGIN: z.url().default('http://localhost:5173'),
  DATA_DIR: z.string().default('data'),
  VAULT_DIR: z.string().default('dev-vault'),
  WEB_DIST: z.string().optional(),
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
