import path from 'node:path';
import { expect, test } from 'vitest';
import { loadConfig, ROOT } from '../src/config.ts';

test('usa padrões de desenvolvimento e resolve caminhos a partir da raiz', () => {
  const config = loadConfig({});
  expect(config.NODE_ENV).toBe('development');
  expect(config.PORT).toBe(8787);
  expect(config.DATA_DIR).toBe(path.join(ROOT, 'data'));
  expect(config.VAULT_DIR).toBe(path.join(ROOT, 'dev-vault'));
  expect(config.WEB_DIST).toBeUndefined();
});

test('mantém caminhos absolutos', () => {
  expect(loadConfig({ VAULT_DIR: '/vault' }).VAULT_DIR).toBe('/vault');
});

test('rejeita porta inválida', () => {
  expect(() => loadConfig({ PORT: 'abc' })).toThrow();
});
