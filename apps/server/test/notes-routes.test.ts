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
        ...(init.body && !(init.body instanceof FormData)
          ? { 'content-type': 'application/json' }
          : {}),
        ...init.headers,
      },
    });
  return { ...ctx, cookie, req };
}

test('CRUD completo de notas, conflito 409, árvore, busca e backlinks', async () => {
  const { req } = await authClient();

  // Criar nota A
  const putA = await req('/api/note?path=Bem-vindo.md', {
    method: 'PUT',
    body: JSON.stringify({
      content: '# Bem-vindo\n\nVeja [[Sefer]] #inicio',
      baseHash: null,
    }),
  });
  expect(putA.status).toBe(200);
  const savedA = (await putA.json()) as { path: string; hash: string };
  expect(savedA.path).toBe('Bem-vindo.md');

  // Conflito ao tentar salvar com hash desatualizado
  const conflict = await req('/api/note?path=Bem-vindo.md', {
    method: 'PUT',
    body: JSON.stringify({ content: 'outro', baseHash: 'hash-errado' }),
  });
  expect(conflict.status).toBe(409);
  const conflictBody = (await conflict.json()) as { error: string; currentHash: string };
  expect(conflictBody.error).toBe('conflict');
  expect(conflictBody.currentHash).toBe(savedA.hash);

  // Criar nota B em subpasta
  const putB = await req('/api/note?path=Projetos/Sefer.md', {
    method: 'PUT',
    body: JSON.stringify({ content: '# Sefer\n\nApp pessoal de notas #sefer', baseHash: null }),
  });
  expect(putB.status).toBe(200);

  // Ler árvore e notas
  const tree = (await (await req('/api/tree')).json()) as { tree: { name: string }[] };
  expect(tree.tree.map((n) => n.name)).toEqual(['Projetos', 'Bem-vindo.md']);

  const notes = (await (await req('/api/notes')).json()) as { notes: { path: string }[] };
  expect(notes.notes.map((n) => n.path)).toEqual(['Bem-vindo.md', 'Projetos/Sefer.md']);

  // Backlinks de Projetos/Sefer.md
  const bl = (await (await req('/api/backlinks?path=Projetos/Sefer.md')).json()) as {
    backlinks: { sourcePath: string }[];
  };
  expect(bl.backlinks.map((b) => b.sourcePath)).toEqual(['Bem-vindo.md']);

  // Busca FTS5
  const search = (await (await req('/api/search?q=pessoal')).json()) as {
    results: { path: string }[];
  };
  expect(search.results.map((r) => r.path)).toEqual(['Projetos/Sefer.md']);

  // Tags
  const tags = (await (await req('/api/tags')).json()) as { tags: { tag: string }[] };
  expect(tags.tags.map((t) => t.tag).sort()).toEqual(['inicio', 'sefer']);

  // Renomear e verificar atualização de links e backlinks
  const rename = await req('/api/notes/rename', {
    method: 'POST',
    body: JSON.stringify({ from: 'Projetos/Sefer.md', to: 'Projetos/SeferApp.md' }),
  });
  expect(rename.status).toBe(200);
  const noteA = (await (await req('/api/note?path=Bem-vindo.md')).json()) as { content: string };
  expect(noteA.content).toContain('[[SeferApp]]');

  // Excluir nota
  const del = await req('/api/note?path=Projetos/SeferApp.md', { method: 'DELETE' });
  expect(del.status).toBe(200);
  expect((await req('/api/note?path=Projetos/SeferApp.md')).status).toBe(404);
});

test('path traversal retorna 400 e pastas podem ser criadas', async () => {
  const { req } = await authClient();
  expect((await req('/api/note?path=../segredo.md')).status).toBe(400);

  const folder = await req('/api/folders', {
    method: 'POST',
    body: JSON.stringify({ path: 'Estudos/2026' }),
  });
  expect(folder.status).toBe(200);
  const tree = (await (await req('/api/tree')).json()) as { tree: { name: string }[] };
  expect(tree.tree.map((n) => n.name)).toContain('Estudos');
});

test('upload e download de anexo de imagem', async () => {
  const { req, cookie, app } = await authClient();
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const form = new FormData();
  form.append('file', new File([png], 'print.png', { type: 'image/png' }));

  const upload = await app.request('/api/attachments', {
    method: 'POST',
    headers: { cookie, origin: 'http://localhost:5173' },
    body: form,
  });
  expect(upload.status).toBe(201);
  const body = (await upload.json()) as { filename: string; path: string };
  expect(body.filename).toBe('print.png');

  const download = await req(`/api/attachments/${encodeURIComponent(body.filename)}`);
  expect(download.status).toBe(200);
  expect(download.headers.get('content-type')).toBe('image/png');
  expect(new Uint8Array(await download.arrayBuffer())).toEqual(png);
});
