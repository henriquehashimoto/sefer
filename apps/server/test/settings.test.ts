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
      theme: null,
      enabledSnippets: [],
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
      theme: null,
      enabledSnippets: [],
    },
  });

  const savedRaw = JSON.parse(readFileSync(path.join(vaultDir, '.sefer', 'settings.json'), 'utf8'));
  expect(savedRaw.colorScheme).toBe('dark');

  const reloaded = await req('/api/settings');
  expect(await reloaded.json()).toEqual({
    settings: {
      colorScheme: 'dark',
      theme: null,
      enabledSnippets: [],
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
      theme: null,
      enabledSnippets: [],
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

test('custom themes API lists, saves, serves text/css with nosniff, and deletes themes', async () => {
  const { req, vaultDir } = await authClient();

  const initialList = await req('/api/themes');
  expect(initialList.status).toBe(200);
  expect(await initialList.json()).toEqual({ themes: [] });

  const css = '.theme-light { --background-primary: #eef4ec; }';
  const putRes = await req('/api/themes/floresta', {
    method: 'PUT',
    body: JSON.stringify({ css }),
  });
  expect(putRes.status).toBe(200);
  expect(await putRes.json()).toEqual({ theme: { name: 'floresta', filename: 'floresta.css' } });
  expect(readFileSync(path.join(vaultDir, '.sefer', 'themes', 'floresta.css'), 'utf8')).toBe(css);

  const listRes = await req('/api/themes');
  expect(await listRes.json()).toEqual({
    themes: [{ name: 'floresta', filename: 'floresta.css' }],
  });

  const getCss = await req('/api/themes/floresta');
  expect(getCss.status).toBe(200);
  expect(getCss.headers.get('content-type')).toContain('text/css');
  expect(getCss.headers.get('x-content-type-options')).toBe('nosniff');
  expect(await getCss.text()).toBe(css);

  // Select theme in settings, then delete it -> active theme resets to null
  const setTheme = await req('/api/settings', {
    method: 'PUT',
    body: JSON.stringify({ theme: 'floresta' }),
  });
  expect(setTheme.status).toBe(200);
  expect(((await setTheme.json()) as { settings: { theme: string | null } }).settings.theme).toBe(
    'floresta',
  );

  const delRes = await req('/api/themes/floresta', { method: 'DELETE' });
  expect(delRes.status).toBe(200);

  const afterDel = await req('/api/settings');
  expect(((await afterDel.json()) as { settings: { theme: string | null } }).settings.theme).toBe(
    null,
  );

  const missing = await req('/api/themes/floresta');
  expect(missing.status).toBe(404);
});

test('custom themes API rejects invalid names, oversized payloads, and symlink escapes', async () => {
  const { req, vaultDir } = await authClient();

  expect(
    (
      await req('/api/themes/..%2Fevil', {
        method: 'PUT',
        body: JSON.stringify({ css: 'body {}' }),
      })
    ).status,
  ).toBe(400);

  expect(
    (
      await req('/api/themes/.hidden', {
        method: 'PUT',
        body: JSON.stringify({ css: 'body {}' }),
      })
    ).status,
  ).toBe(400);

  expect(
    (
      await req('/api/themes/evil.js', {
        method: 'PUT',
        body: JSON.stringify({ css: 'body {}' }),
      })
    ).status,
  ).toBe(400);

  expect(
    (
      await req('/api/snippets/evil.html', {
        method: 'PUT',
        body: JSON.stringify({ css: 'body {}' }),
      })
    ).status,
  ).toBe(400);

  const tooBig = 'a'.repeat(600 * 1024);
  expect(
    (
      await req('/api/themes/huge', {
        method: 'PUT',
        body: JSON.stringify({ css: tooBig }),
      })
    ).status,
  ).toBe(413);

  const outsideDir = mkdtempSync(path.join(tmpdir(), 'sefer-outside-theme-'));
  writeFileSync(path.join(outsideDir, 'secret.css'), 'body { color: red; }', 'utf8');
  mkdirSync(path.join(vaultDir, '.sefer', 'themes'), { recursive: true });
  symlinkSync(
    path.join(outsideDir, 'secret.css'),
    path.join(vaultDir, '.sefer', 'themes', 'escape.css'),
  );

  expect((await req('/api/themes/escape')).status).toBe(400);
});

test('CSS snippets API lists, creates, edits, serves, persists enabled list, and cleans up on delete', async () => {
  const { req, vaultDir } = await authClient();

  expect(await (await req('/api/snippets')).json()).toEqual({ snippets: [] });

  const css1 = ':root { --file-line-width: 58rem; }';
  const put1 = await req('/api/snippets/leitura-ampla', {
    method: 'PUT',
    body: JSON.stringify({ css: css1 }),
  });
  expect(put1.status).toBe(200);
  expect(readFileSync(path.join(vaultDir, '.sefer', 'snippets', 'leitura-ampla.css'), 'utf8')).toBe(
    css1,
  );

  const get1 = await req('/api/snippets/leitura-ampla');
  expect(get1.status).toBe(200);
  expect(get1.headers.get('content-type')).toContain('text/css');
  expect(get1.headers.get('x-content-type-options')).toBe('nosniff');
  expect(await get1.text()).toBe(css1);

  // Enable snippet (with duplicate to verify deduplication)
  const enableRes = await req('/api/settings', {
    method: 'PUT',
    body: JSON.stringify({ enabledSnippets: ['leitura-ampla', 'leitura-ampla'] }),
  });
  expect(enableRes.status).toBe(200);
  expect(
    ((await enableRes.json()) as { settings: { enabledSnippets: string[] } }).settings
      .enabledSnippets,
  ).toEqual(['leitura-ampla']);

  // Deleting snippet removes it from enabledSnippets as well
  const delRes = await req('/api/snippets/leitura-ampla', { method: 'DELETE' });
  expect(delRes.status).toBe(200);

  const afterDel = (await (await req('/api/settings')).json()) as {
    settings: { enabledSnippets: string[] };
  };
  expect(afterDel.settings.enabledSnippets).toEqual([]);
  expect((await req('/api/snippets/leitura-ampla')).status).toBe(404);
});

test('PUT /api/settings validates and persists graphGroups without clobbering other settings', async () => {
  const { req } = await authClient();

  await req('/api/settings', {
    method: 'PUT',
    body: JSON.stringify({ colorScheme: 'dark', theme: 'floresta' }),
  });

  const invalid = await req('/api/settings', {
    method: 'PUT',
    body: JSON.stringify({
      graphGroups: [{ id: 'g1', query: 'tag:sefer', color: 'not-a-hex' }],
    }),
  });
  expect(invalid.status).toBe(400);

  const groups = [
    { id: 'g1', query: 'tag:sefer', color: '#b45309' },
    { id: 'g2', query: 'path:Projetos', color: '#0f766e' },
  ];
  const saved = await req('/api/settings', {
    method: 'PUT',
    body: JSON.stringify({ graphGroups: groups }),
  });
  expect(saved.status).toBe(200);
  expect(await saved.json()).toEqual({
    settings: {
      colorScheme: 'dark',
      theme: 'floresta',
      enabledSnippets: [],
      graphGroups: groups,
    },
  });

  // Subsequent appearance update preserves graphGroups
  const afterAppearance = await req('/api/settings', {
    method: 'PUT',
    body: JSON.stringify({ colorScheme: 'light' }),
  });
  expect(await afterAppearance.json()).toEqual({
    settings: {
      colorScheme: 'light',
      theme: 'floresta',
      enabledSnippets: [],
      graphGroups: groups,
    },
  });
});
