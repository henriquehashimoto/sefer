import { existsSync, readFileSync } from 'node:fs';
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

async function putCanvas(
  req: (url: string, init?: RequestInit) => Response | Promise<Response>,
  path: string,
  doc: object,
) {
  const res = await req(`/api/canvas?path=${encodeURIComponent(path)}`, {
    method: 'PUT',
    body: JSON.stringify({ content: JSON.stringify(doc), baseHash: null }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { hash: string };
}

test('canvas: renomear move o arquivo; destino existente dá 409; origem ausente dá 404', async () => {
  const { req } = await authClient();
  await putCanvas(req, 'a.canvas', { nodes: [], edges: [] });
  await putCanvas(req, 'b.canvas', { nodes: [], edges: [] });
  const rename = (from: string, to: string) =>
    req('/api/canvas/rename', { method: 'POST', body: JSON.stringify({ from, to }) });

  expect((await rename('a.canvas', 'b.canvas')).status).toBe(409);
  expect((await rename('x.canvas', 'y.canvas')).status).toBe(404);
  expect((await rename('a.canvas', 'a.md')).status).toBe(400);
  const ok = await rename('a.canvas', 'Pasta/c.canvas');
  expect(ok.status).toBe(200);
  expect(((await ok.json()) as { path: string }).path).toBe('Pasta/c.canvas');
  expect((await req('/api/canvas?path=a.canvas')).status).toBe(404);
  expect((await req('/api/canvas?path=Pasta/c.canvas')).status).toBe(200);
});

test('canvas: excluir manda para a lixeira e salvar um canvas apagado não o recria', async () => {
  const { req, vaultDir } = await authClient();
  const { hash } = await putCanvas(req, 'a.canvas', { nodes: [], edges: [] });

  expect((await req('/api/canvas?path=a.canvas', { method: 'DELETE' })).status).toBe(200);
  expect((await req('/api/canvas?path=a.canvas')).status).toBe(404);
  expect((await req('/api/canvas?path=a.canvas', { method: 'DELETE' })).status).toBe(404);
  expect(existsSync(path.join(vaultDir, '.trash', 'a.canvas'))).toBe(true);

  const stale = await req('/api/canvas?path=a.canvas', {
    method: 'PUT',
    body: JSON.stringify({ content: EMPTY, baseHash: hash }),
  });
  expect(stale.status).toBe(404);
  expect(existsSync(path.join(vaultDir, 'a.canvas'))).toBe(false);
});

test('renomear uma nota atualiza os cards de nota nos canvas e preserva o resto', async () => {
  const { req, vaultDir } = await authClient();
  await req('/api/note?path=Ideia.md', {
    method: 'PUT',
    body: JSON.stringify({ content: '# Ideia', baseHash: null }),
  });
  const card = { type: 'file', x: 0, y: 0, width: 300, height: 160 };
  await putCanvas(req, 'Fluxos/f.canvas', {
    nodes: [
      { id: '1', file: 'Ideia.md', ...card },
      { id: '2', file: 'Outra.md', ...card },
      { id: '3', type: 'text', text: 'Ideia.md', x: 0, y: 0, width: 1, height: 1 },
    ],
    edges: [],
    custom: true,
  });
  await putCanvas(req, 'vazio.canvas', { nodes: [], edges: [] });

  const res = await req('/api/notes/rename', {
    method: 'POST',
    body: JSON.stringify({ from: 'Ideia.md', to: 'Pasta/Ideia nova.md' }),
  });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { updatedPaths: string[]; updatedCanvases: string[] };
  expect(body.updatedCanvases).toEqual(['Fluxos/f.canvas']);

  const saved = JSON.parse(readFileSync(path.join(vaultDir, 'Fluxos/f.canvas'), 'utf8'));
  expect(saved.nodes.map((n: { file?: string; text?: string }) => n.file ?? n.text)).toEqual([
    'Pasta/Ideia nova.md',
    'Outra.md',
    'Ideia.md',
  ]);
  expect(saved.custom).toBe(true);
});
