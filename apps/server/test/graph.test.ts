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

test('GET /api/graph exige autenticação', async () => {
  const { app } = await setupApp();
  expect((await app.request('/api/graph')).status).toBe(401);
});

test('GET /api/graph retorna notas indexadas, pastas, tags, grau e arestas resolvidas sem self-loops nem duplicatas', async () => {
  const { req } = await authClient();

  await req('/api/note?path=Bem-vindo.md', {
    method: 'PUT',
    body: JSON.stringify({
      content:
        '---\ntags: [sefer]\n---\n# Bem-vindo\n\nVeja [[Sefer]], [[Sefer|app]] e [[Bem-vindo]]. #dica',
      baseHash: null,
    }),
  });
  await req('/api/note?path=Projetos/Sefer.md', {
    method: 'PUT',
    body: JSON.stringify({ content: '# Sefer\n\nApp de notas #sefer', baseHash: null }),
  });
  await req('/api/note?path=Solta.md', {
    method: 'PUT',
    body: JSON.stringify({ content: '# Solta\n\nSem links', baseHash: null }),
  });

  const res = await req('/api/graph?unresolved=false');
  expect(res.status).toBe(200);
  const body = (await res.json()) as {
    nodes: {
      id: string;
      label: string;
      path: string | null;
      folder: string;
      tags: string[];
      exists: boolean;
      degree: number;
    }[];
    edges: { source: string; target: string; isEmbed: boolean }[];
  };

  expect(body.nodes).toEqual([
    {
      id: 'Bem-vindo.md',
      label: 'Bem-vindo',
      path: 'Bem-vindo.md',
      folder: '',
      tags: ['sefer', 'dica'],
      exists: true,
      degree: 1,
    },
    {
      id: 'Projetos/Sefer.md',
      label: 'Sefer',
      path: 'Projetos/Sefer.md',
      folder: 'Projetos',
      tags: ['sefer'],
      exists: true,
      degree: 1,
    },
    {
      id: 'Solta.md',
      label: 'Solta',
      path: 'Solta.md',
      folder: '',
      tags: [],
      exists: true,
      degree: 0,
    },
  ]);

  expect(body.edges).toEqual([
    { source: 'Bem-vindo.md', target: 'Projetos/Sefer.md', isEmbed: false },
  ]);
});
