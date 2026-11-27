import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { sessionCookie, setupApp } from './helpers.ts';

async function authClient() {
  const ctx = await setupApp();
  const cookie = sessionCookie(await ctx.login());
  const req = (url: string, init: RequestInit = {}) =>
    ctx.app.request(url, {
      ...init,
      headers: {
        cookie,
        origin: 'http://localhost:5173',
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        ...init.headers,
      },
    });
  return { ...ctx, req };
}

test('GET /api/settings requires auth and returns default settings when file is absent', async () => {
  const { app, req, vaultDir } = await authClient();

  const unauth = await app.request('/api/settings');
  expect(unauth.status).toBe(401);

  const res = await req('/api/settings');
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    settings: {
      colorScheme: 'system',
    },
  });
  expect(existsSync(path.join(vaultDir, '.sefer', 'settings.json'))).toBe(false);
});

test('PUT /api/settings validates input, writes .sefer/settings.json atomically, and keeps .sefer hidden from notes', async () => {
  const { req, vaultDir } = await authClient();

  const bad = await req('/api/settings', {
    method: 'PUT',
    body: JSON.stringify({ colorScheme: 'neon' }),
  });
  expect(bad.status).toBe(400);

  const updated = await req('/api/settings', {
    method: 'PUT',
    body: JSON.stringify({ colorScheme: 'dark' }),
  });
  expect(updated.status).toBe(200);
  expect(await updated.json()).toEqual({
    settings: {
      colorScheme: 'dark',
    },
  });

  const savedRaw = JSON.parse(readFileSync(path.join(vaultDir, '.sefer', 'settings.json'), 'utf8'));
  expect(savedRaw.colorScheme).toBe('dark');

  const reloaded = await req('/api/settings');
  expect(await reloaded.json()).toEqual({
    settings: {
      colorScheme: 'dark',
    },
  });

  const treeRes = await req('/api/tree');
  const treeBody = (await treeRes.json()) as { tree: { name: string }[] };
  expect(treeBody.tree.some((n) => n.name === '.sefer')).toBe(false);

  const directNote = await req('/api/note?path=.sefer/settings.json');
  expect(directNote.status).toBe(400);
});

test('GET /api/settings falls back to defaults when settings.json is corrupted', async () => {
  const { req, vaultDir } = await authClient();
  mkdirSync(path.join(vaultDir, '.sefer'), { recursive: true });
  writeFileSync(path.join(vaultDir, '.sefer', 'settings.json'), '{not-valid-json', 'utf8');

  const res = await req('/api/settings');
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    settings: {
      colorScheme: 'system',
    },
  });
});

test('settings endpoints reject .sefer symlinks escaping the vault', async () => {
  const { req, vaultDir } = await authClient();
  const outsideDir = mkdtempSync(path.join(tmpdir(), 'sefer-outside-'));
  symlinkSync(outsideDir, path.join(vaultDir, '.sefer'));

  const getRes = await req('/api/settings');
  expect(getRes.status).toBe(400);

  const putRes = await req('/api/settings', {
    method: 'PUT',
    body: JSON.stringify({ colorScheme: 'light' }),
  });
  expect(putRes.status).toBe(400);
});
