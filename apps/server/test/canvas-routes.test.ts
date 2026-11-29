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

const EMPTY = JSON.stringify({ nodes: [], edges: [] });

test('canvas: cria, lê, lista na árvore e detecta conflito', async () => {
  const { req } = await authClient();

  const put = await req('/api/canvas?path=Fluxos/Ideias.canvas', {
    method: 'PUT',
    body: JSON.stringify({ content: EMPTY, baseHash: null }),
  });
  expect(put.status).toBe(200);
  const saved = (await put.json()) as { path: string; hash: string };
  expect(saved.path).toBe('Fluxos/Ideias.canvas');

  const got = (await (await req('/api/canvas?path=Fluxos/Ideias.canvas')).json()) as {
    content: string;
    hash: string;
  };
  expect(got.content).toBe(EMPTY);
  expect(got.hash).toBe(saved.hash);

  const tree = (await (await req('/api/tree')).json()) as {
    tree: { name: string; children?: { name: string }[] }[];
  };
  expect(tree.tree[0]?.children?.map((n) => n.name)).toEqual(['Ideias.canvas']);

  const stale = await req('/api/canvas?path=Fluxos/Ideias.canvas', {
    method: 'PUT',
    body: JSON.stringify({ content: EMPTY, baseHash: 'hash-errado' }),
  });
  expect(stale.status).toBe(409);
  expect(((await stale.json()) as { error: string }).error).toBe('conflict');

  const again = await req('/api/canvas?path=Fluxos/Ideias.canvas', {
    method: 'PUT',
    body: JSON.stringify({ content: EMPTY, baseHash: null }),
  });
  expect(again.status).toBe(409);
});

test('canvas: rejeita JSON inválido, schema inválido e caminhos inválidos', async () => {
  const { req } = await authClient();
  const put = (path: string, content: string) =>
    req(`/api/canvas?path=${encodeURIComponent(path)}`, {
      method: 'PUT',
      body: JSON.stringify({ content, baseHash: null }),
    });

  expect((await put('a.canvas', 'não é json')).status).toBe(400);
  expect((await put('a.canvas', JSON.stringify({ nodes: 'x' }))).status).toBe(400);
  expect(
    (await put('a.canvas', JSON.stringify({ nodes: [{ id: '1', type: 'text', x: 0 }] }))).status,
  ).toBe(400);
  expect((await put('a.md', EMPTY)).status).toBe(400);
  expect((await put('../fora.canvas', EMPTY)).status).toBe(400);
  expect((await req('/api/canvas?path=nao-existe.canvas')).status).toBe(404);
});

test('canvas: preserva campos desconhecidos e não entra no índice de notas', async () => {
  const { req } = await authClient();
  const content = JSON.stringify({
    nodes: [{ id: 'n1', type: 'text', text: 'oi', x: 0, y: 0, width: 200, height: 80, extra: 1 }],
    edges: [],
    custom: true,
  });
  expect(
    (
      await req('/api/canvas?path=c.canvas', {
        method: 'PUT',
        body: JSON.stringify({ content, baseHash: null }),
      })
    ).status,
  ).toBe(200);
  const got = (await (await req('/api/canvas?path=c.canvas')).json()) as { content: string };
  expect(got.content).toBe(content);

  const notes = (await (await req('/api/notes')).json()) as { notes: unknown[] };
  expect(notes.notes).toEqual([]);
});
