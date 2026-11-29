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

test('GET /api/graph retorna notas, pastas, tags, grau e desduplica links bidirecionais e self-loops', async () => {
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
    body: JSON.stringify({
      content: '# Sefer\n\nVolta para [[Bem-vindo]] #sefer',
      baseHash: null,
    }),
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
    edges: { source: string; target: string }[];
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
      eventId: null,
    },
    {
      id: 'Projetos/Sefer.md',
      label: 'Sefer',
      path: 'Projetos/Sefer.md',
      folder: 'Projetos',
      tags: ['sefer'],
      exists: true,
      degree: 1,
      eventId: null,
    },
    {
      id: 'Solta.md',
      label: 'Solta',
      path: 'Solta.md',
      folder: '',
      tags: [],
      exists: true,
      degree: 0,
      eventId: null,
    },
  ]);

  expect(body.edges).toEqual([{ source: 'Bem-vindo.md', target: 'Projetos/Sefer.md' }]);
});

test('GET /api/graph inclui links para notas não criadas ignorando anexos e respeita unresolved=false', async () => {
  const { req } = await authClient();

  await req('/api/note?path=A.md', {
    method: 'PUT',
    body: JSON.stringify({
      content: '# A\n\nVeja [[Nota Futura]], [[nota futura|outra]] e ![[foto.png]] e ![[doc.pdf]].',
      baseHash: null,
    }),
  });
  await req('/api/note?path=B.md', {
    method: 'PUT',
    body: JSON.stringify({ content: '# B\n\nTambém aponta para [[Nota Futura]].', baseHash: null }),
  });

  const withUnresolved = (await (await req('/api/graph')).json()) as {
    nodes: { id: string; label: string; path: string | null; exists: boolean; degree: number }[];
    edges: { source: string; target: string }[];
  };

  const ghost = withUnresolved.nodes.find((n) => !n.exists);
  expect(ghost).toEqual({
    id: 'unresolved:nota futura',
    label: 'Nota Futura',
    path: null,
    folder: '',
    tags: [],
    exists: false,
    degree: 2,
    eventId: null,
  });
  expect(withUnresolved.nodes.some((n) => n.label.includes('foto.png'))).toBe(false);
  expect(withUnresolved.nodes.some((n) => n.label.includes('doc.pdf'))).toBe(false);
  expect(withUnresolved.edges).toEqual([
    { source: 'A.md', target: 'unresolved:nota futura' },
    { source: 'B.md', target: 'unresolved:nota futura' },
  ]);

  const withoutUnresolved = (await (await req('/api/graph?unresolved=false')).json()) as {
    nodes: { exists: boolean }[];
    edges: unknown[];
  };
  expect(withoutUnresolved.nodes.every((n) => n.exists)).toBe(true);
  expect(withoutUnresolved.edges).toEqual([]);
});

test('GET /api/graph?center=&depth= retorna subgrafo local por BFS não-direcionado e rejeita path inválido ou vazio', async () => {
  const { req } = await authClient();

  await req('/api/note?path=A.md', {
    method: 'PUT',
    body: JSON.stringify({ content: '# A\n\n[[B]]', baseHash: null }),
  });
  await req('/api/note?path=B.md', {
    method: 'PUT',
    body: JSON.stringify({ content: '# B\n\n[[C]]', baseHash: null }),
  });
  await req('/api/note?path=C.md', {
    method: 'PUT',
    body: JSON.stringify({ content: '# C\n\n[[D]]', baseHash: null }),
  });
  await req('/api/note?path=D.md', {
    method: 'PUT',
    body: JSON.stringify({ content: '# D', baseHash: null }),
  });

  // Path traversal ou center vazio -> 400
  expect((await req('/api/graph?center=../fora.md')).status).toBe(400);
  expect((await req('/api/graph?center=')).status).toBe(400);

  // Profundidade 1 a partir de B -> A, B, C
  const d1 = (await (await req('/api/graph?center=B.md&depth=1')).json()) as {
    nodes: { id: string; degree: number }[];
    edges: { source: string; target: string }[];
  };
  expect(d1.nodes.map((n) => `${n.id}:${n.degree}`)).toEqual(['A.md:1', 'B.md:2', 'C.md:1']);
  expect(d1.edges).toHaveLength(2);

  // Profundidade 2 a partir de B -> inclui D também
  const d2 = (await (await req('/api/graph?center=B.md&depth=2')).json()) as {
    nodes: { id: string }[];
  };
  expect(d2.nodes.map((n) => n.id)).toEqual(['A.md', 'B.md', 'C.md', 'D.md']);

  // Nota inexistente -> grafo vazio
  const missing = (await (await req('/api/graph?center=NaoExiste.md&depth=1')).json()) as {
    nodes: unknown[];
    edges: unknown[];
  };
  expect(missing).toEqual({ nodes: [], edges: [] });
});

test('GET /api/graph expõe eventId em notas ligadas a eventos no grafo global e local', async () => {
  const { req } = await authClient();

  await req('/api/note?path=Daily/2026-11-28.md', {
    method: 'PUT',
    body: JSON.stringify({ content: '# 2026-11-28\n', baseHash: null }),
  });
  await req('/api/note?path=Eventos/Reuniao.md', {
    method: 'PUT',
    body: JSON.stringify({
      content: '---\nevent: reuniao\n---\n# Reunião\n\n[[Daily/2026-11-28]]',
      baseHash: null,
    }),
  });

  const global = (await (await req('/api/graph')).json()) as {
    nodes: { id: string; eventId: string | null }[];
  };
  expect(global.nodes.find((n) => n.id === 'Eventos/Reuniao.md')?.eventId).toBe('reuniao');
  expect(global.nodes.find((n) => n.id === 'Daily/2026-11-28.md')?.eventId).toBeNull();

  const local = (await (await req('/api/graph?center=Daily/2026-11-28.md&depth=1')).json()) as {
    nodes: { id: string; eventId: string | null }[];
  };
  expect(local.nodes.find((n) => n.id === 'Eventos/Reuniao.md')?.eventId).toBe('reuniao');
});
