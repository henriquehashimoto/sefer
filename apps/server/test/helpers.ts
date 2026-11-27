import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.ts';
import { hashPassword } from '../src/auth/password.ts';
import { base32Decode, generateTotp } from '../src/auth/totp.ts';
import { saveUser } from '../src/auth/users.ts';
import { loadConfig } from '../src/config.ts';
import { openDb } from '../src/db.ts';
import { createIndexer } from '../src/index/indexer.ts';

export const PASSWORD = 'senha-de-teste-forte';
export const SECRET = 'JBSWY3DPEHPK3PXP';

export async function setupApp({
  withUser = true,
  env = {},
  fetch,
}: {
  withUser?: boolean;
  env?: Record<string, string>;
  fetch?: typeof globalThis.fetch;
} = {}) {
  const vaultDir = mkdtempSync(path.join(tmpdir(), 'sefer-app-vault-'));
  const db = openDb(':memory:');
  const indexer = createIndexer(db, vaultDir);
  let time = Date.UTC(2026, 10, 27, 12, 0, 0);
  const clock = {
    now: () => time,
    advance: (ms: number) => {
      time += ms;
    },
  };
  if (withUser) saveUser(db, { passwordHash: await hashPassword(PASSWORD), totpSecret: SECRET });
  const app = createApp({
    db,
    indexer,
    config: loadConfig({ NODE_ENV: 'test', VAULT_DIR: vaultDir, ...env }),
    now: clock.now,
    fetch,
  });
  const validCode = (offsetMs = 0) => generateTotp(base32Decode(SECRET), clock.now() + offsetMs);
  const login = (password = PASSWORD, code = validCode()) =>
    app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password, code }),
    });
  return { app, db, vaultDir, indexer, clock, login, validCode };
}

export function sessionCookie(res: Response): string {
  const match = (res.headers.get('set-cookie') ?? '').match(/sefer_session=([^;]+)/);
  if (!match) throw new Error('resposta sem cookie de sessão');
  return `sefer_session=${match[1]}`;
}
