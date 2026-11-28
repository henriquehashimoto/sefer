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

test('recusa GOOGLE_BASE_URL (Google falso) em produção', () => {
  expect(() =>
    loadConfig({ NODE_ENV: 'production', GOOGLE_BASE_URL: 'http://127.0.0.1:8789' }),
  ).toThrow();
  expect(
    loadConfig({ NODE_ENV: 'test', GOOGLE_BASE_URL: 'http://127.0.0.1:8789' }).GOOGLE_BASE_URL,
  ).toBe('http://127.0.0.1:8789');
});
