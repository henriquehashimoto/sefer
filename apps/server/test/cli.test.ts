import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { openDb } from '../src/db.ts';

const CLI_PATH = path.resolve(import.meta.dirname, '../src/cli.ts');

test('cli reindex reconstrói o índice a partir do vault', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sefer-cli-'));
  const vaultDir = path.join(dir, 'vault');
  const dataDir = path.join(dir, 'data');
  const notePath = path.join(vaultDir, 'NotaCli.md');
  execFileSync('mkdir', ['-p', vaultDir]);
  writeFileSync(notePath, '# Nota da CLI\n\nConteúdo');

  const out = execFileSync('node', [CLI_PATH, 'reindex'], {
    env: { ...process.env, VAULT_DIR: vaultDir, DATA_DIR: dataDir },
    encoding: 'utf8',
  });
  expect(out).toContain('Índice reconstruído: 1 nota(s).');

  const db = openDb(path.join(dataDir, 'sefer.db'));
  const rows = db.prepare('select path, title from notes').all();
  db.close();
  expect(rows).toEqual([{ path: 'NotaCli.md', title: 'Nota da CLI' }]);
});
