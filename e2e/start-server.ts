import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { hashPassword } from '../apps/server/src/auth/password.ts';
import { saveUser } from '../apps/server/src/auth/users.ts';
import { openDb } from '../apps/server/src/db.ts';
import { E2E_PASSWORD, E2E_PORT, E2E_SECRET } from './constants.ts';

const dir = mkdtempSync(path.join(tmpdir(), 'sefer-e2e-'));
const dataDir = path.join(dir, 'data');
const vaultDir = path.join(dir, 'vault');
cpSync(path.resolve(import.meta.dirname, '../fixtures/vault'), vaultDir, { recursive: true });

Object.assign(process.env, {
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: String(E2E_PORT),
  PUBLIC_ORIGIN: `http://127.0.0.1:${E2E_PORT}`,
  DATA_DIR: dataDir,
  VAULT_DIR: vaultDir,
  WEB_DIST: path.resolve(import.meta.dirname, '../apps/web/dist'),
});

const db = openDb(path.join(dataDir, 'sefer.db'));
saveUser(db, { passwordHash: await hashPassword(E2E_PASSWORD), totpSecret: E2E_SECRET });
db.close();

await import('../apps/server/src/index.ts');
