import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';

const SCRIPT = path.join(import.meta.dirname, 'vault-backup.sh');
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const backup = (vault: string) => execFileSync('bash', [SCRIPT, vault], { encoding: 'utf8' });

function makeVault() {
  const dir = mkdtempSync(path.join(tmpdir(), 'sefer-backup-'));
  const remote = path.join(dir, 'remote.git');
  const vault = path.join(dir, 'vault');
  git(dir, 'init', '-q', '--bare', remote);
  git(dir, 'init', '-q', '-b', 'main', vault);
  git(vault, 'remote', 'add', 'origin', remote);
  return { remote, vault };
}

test('commita mudanças e envia para o remoto', () => {
  const { remote, vault } = makeVault();
  writeFileSync(path.join(vault, 'nota.md'), '# Oi\n');
  backup(vault);
  expect(git(remote, 'rev-list', '--count', 'main')).toBe('1');
});

test('não cria commit quando não há mudanças', () => {
  const { remote, vault } = makeVault();
  writeFileSync(path.join(vault, 'nota.md'), '# Oi\n');
  backup(vault);
  backup(vault);
  expect(git(remote, 'rev-list', '--count', 'main')).toBe('1');
});

test('falha se o vault não for um repositório git', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sefer-backup-'));
  expect(() => backup(dir)).toThrow();
});
