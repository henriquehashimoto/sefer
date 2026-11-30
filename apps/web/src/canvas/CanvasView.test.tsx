import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { CanvasView } from './CanvasView.tsx';

beforeEach(() => {
  // React Flow mede o DOM; o jsdom não tem essas APIs.
  class RO {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', RO);
  vi.stubGlobal(
    'DOMMatrixReadOnly',
    class {
      m22 = 1;
    },
  );
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mockApi(initial: object, putStatus = 200, notes: Record<string, string> = {}) {
  const puts: { content: string; baseHash: string | null }[] = [];
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      puts.push(JSON.parse(String(init.body)));
      if (putStatus === 409) {
        return Response.json(
          { error: 'conflict', currentContent: '{"nodes":[],"edges":[]}', currentHash: 'disco' },
          { status: 409 },
        );
      }
      return Response.json({ path: 'a.canvas', hash: `h${puts.length}`, mtimeMs: 1 });
    }
    const notePath = new URL(_url, 'http://x').searchParams.get('path') ?? '';
    if (_url.startsWith('/api/note?')) {
      const body = notes[notePath];
      return body === undefined
        ? Response.json({ error: 'not_found' }, { status: 404 })
        : Response.json({ path: notePath, content: body, hash: 'n', mtimeMs: 1 });
    }
    return Response.json({
      path: 'a.canvas',
      content: JSON.stringify(initial),
      hash: 'h0',
      mtimeMs: 1,
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return puts;
}

test('carrega o canvas, cria um card de texto, edita e salva com o baseHash anterior', async () => {
  const user = userEvent.setup();
  const puts = mockApi({
    nodes: [{ id: 'n1', type: 'text', text: 'Existente', x: 0, y: 0, width: 200, height: 80 }],
    edges: [],
  });
  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);

  expect(await screen.findByText('Existente')).toBeTruthy();
  expect(puts).toHaveLength(0); // abrir não grava

  await user.click(screen.getByRole('button', { name: 'Novo card de texto' }));
  // O card novo já nasce em edição.
  const box = await screen.findByLabelText('Editar texto do card');
  fireEvent.change(box, { target: { value: 'Olá **mundo**' } });
  fireEvent.blur(box);

  await waitFor(() => expect(puts).toHaveLength(1), { timeout: 3000 });
  const saved = JSON.parse(puts[0]?.content ?? '{}');
  expect(puts[0]?.baseHash).toBe('h0');
  expect(saved.nodes).toHaveLength(2);
  expect(saved.nodes[1]).toMatchObject({ type: 'text', text: 'Olá **mundo**' });
  expect(screen.getByText('mundo').tagName).toBe('STRONG');
});

test('conflito ao salvar abre o ConflictModal e "Usar versão do disco" recarrega o quadro', async () => {
  const user = userEvent.setup();
  mockApi(
    { nodes: [{ id: 'n1', type: 'text', text: 'Local', x: 0, y: 0, width: 200, height: 80 }] },
    409,
  );
  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);
  await screen.findByText('Local');

  await user.click(screen.getByRole('button', { name: 'Novo card de texto' }));
  await screen.findByRole('dialog', {}, { timeout: 3000 });
  await user.click(screen.getByRole('button', { name: 'Usar versão do disco' }));
  await waitFor(() => expect(screen.queryByText('Local')).toBeNull());
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('card de nota mostra título e trecho, abre com duplo clique e avisa nota ausente', async () => {
  mockApi(
    {
      nodes: [
        { id: 'n', type: 'file', file: 'Sefer.md', x: 0, y: 0, width: 300, height: 160 },
        { id: 'x', type: 'file', file: 'Apagada.md', x: 400, y: 0, width: 300, height: 160 },
      ],
    },
    200,
    { 'Sefer.md': '# Sefer\n\nApp de **notas** pessoal' },
  );
  const onOpenNote = vi.fn();
  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={onOpenNote} />);

  expect(await screen.findByText('Sefer')).toBeTruthy();
  expect(screen.getByText(/App de \*\*notas\*\* pessoal/)).toBeTruthy();
  expect(await screen.findByText('Nota não encontrada')).toBeTruthy();

  fireEvent.doubleClick(screen.getByRole('button', { name: 'Abrir nota Sefer' }));
  expect(onOpenNote).toHaveBeenCalledWith('Sefer.md');
});

test('Adicionar nota usa o seletor e salva um nó file', async () => {
  const user = userEvent.setup();
  const puts = mockApi({ nodes: [], edges: [] });
  render(
    <CanvasView
      path="a.canvas"
      notes={[{ path: 'Ideias.md', title: 'Ideias', aliases: [], mtimeMs: 1 }]}
      onOpenNote={vi.fn()}
    />,
  );
  await user.click(await screen.findByRole('button', { name: 'Adicionar nota' }));
  await user.click(await screen.findByRole('button', { name: /Ideias/ }));

  await waitFor(() => expect(puts).toHaveLength(1), { timeout: 3000 });
  expect(JSON.parse(puts[0]?.content ?? '{}').nodes[0]).toMatchObject({
    type: 'file',
    file: 'Ideias.md',
  });
});

test('salvamentos não se sobrepõem: o segundo PUT usa o hash devolvido pelo primeiro', async () => {
  const user = userEvent.setup();
  const bodies: { baseHash: string | null }[] = [];
  const releases: (() => void)[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== 'PUT') {
        return Response.json({ path: 'a.canvas', content: '{}', hash: 'h0', mtimeMs: 1 });
      }
      bodies.push(JSON.parse(String(init.body)));
      const n = bodies.length;
      await new Promise<void>((resolve) => releases.push(resolve));
      return Response.json({ path: 'a.canvas', hash: `h${n}`, mtimeMs: 1 });
    }),
  );
  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);
  const add = await screen.findByRole('button', { name: 'Novo card de texto' });

  await user.click(add);
  await waitFor(() => expect(bodies).toHaveLength(1), { timeout: 3000 });
  await user.click(add); // novo debounce enquanto o primeiro PUT ainda não respondeu
  await new Promise((r) => setTimeout(r, 900));
  expect(bodies).toHaveLength(1);

  releases[0]?.();
  await waitFor(() => expect(bodies).toHaveLength(2), { timeout: 3000 });
  expect(bodies.map((b) => b.baseHash)).toEqual(['h0', 'h1']);
  releases[1]?.();
});

test('atalhos: T cria card, N abre o seletor, Esc limpa a seleção e ? lista os atalhos', async () => {
  const user = userEvent.setup();
  mockApi({ nodes: [], edges: [] });
  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);
  await screen.findByRole('button', { name: 'Novo card de texto' });

  await user.keyboard('t');
  expect(await screen.findByLabelText('Editar texto do card')).toBeTruthy();
  expect(document.querySelector('.react-flow__node.selected')).not.toBeNull();
  await user.keyboard('{Escape}'); // sai da edição
  await user.keyboard('{Escape}'); // limpa a seleção
  expect(document.querySelector('.react-flow__node.selected')).toBeNull();

  await user.keyboard('?');
  expect(screen.getByRole('region', { name: 'Atalhos do canvas' })).toBeTruthy();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('region', { name: 'Atalhos do canvas' })).toBeNull();

  await user.keyboard('n');
  expect(await screen.findByRole('dialog', { name: 'Abrir nota rapidamente' })).toBeTruthy();
});

test('atalhos não agem enquanto o texto de um card está sendo editado', async () => {
  mockApi({
    nodes: [{ id: 'n1', type: 'text', text: 'x', x: 0, y: 0, width: 200, height: 80 }],
  });
  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);
  fireEvent.doubleClick(await screen.findByRole('button', { name: 'Card de texto' }));
  const box = screen.getByLabelText('Editar texto do card');
  fireEvent.keyDown(box, { key: 't' });
  expect(screen.getAllByLabelText('Editar texto do card')).toHaveLength(1);
  expect(screen.queryAllByRole('button', { name: 'Card de texto' })).toHaveLength(0);
});

const statusText = () => screen.getByTestId('save-status').textContent;

test('estado do salvamento: Salvo → Não salvo → Salvo; selecionar não suja', async () => {
  const user = userEvent.setup();
  const puts = mockApi({ nodes: [], edges: [] });
  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);
  await screen.findByRole('button', { name: 'Novo card de texto' });
  expect(statusText()).toBe('Salvo');
  expect(screen.getByTestId('save-status').getAttribute('aria-live')).toBe('polite');

  await user.keyboard('t');
  expect(statusText()).toBe('Não salvo');
  const unload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);

  await waitFor(() => expect(statusText()).toBe('Salvo'), { timeout: 3000 });
  expect(puts).toHaveLength(1);
  // O aviso é removido num efeito, um instante depois do texto "Salvo".
  await waitFor(() => {
    const saved = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(saved);
    expect(saved.defaultPrevented).toBe(false);
  });

  await user.keyboard('{Escape}'); // só muda a seleção
  await new Promise((r) => setTimeout(r, 800));
  expect(statusText()).toBe('Salvo');
  expect(puts).toHaveLength(1);
});

test('estado do salvamento: falha mostra erro e "Tentar de novo" grava', async () => {
  const user = userEvent.setup();
  let fail = true;
  const puts: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== 'PUT') {
        return Response.json({ path: 'a.canvas', content: '{}', hash: 'h0', mtimeMs: 1 });
      }
      if (fail) return Response.json({ error: 'boom' }, { status: 500 });
      puts.push(String(init.body));
      return Response.json({ path: 'a.canvas', hash: 'h1', mtimeMs: 1 });
    }),
  );
  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);
  await screen.findByRole('button', { name: 'Novo card de texto' });

  await user.keyboard('t');
  await waitFor(() => expect(statusText()).toBe('Erro ao salvar'), { timeout: 3000 });

  fail = false;
  await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
  await waitFor(() => expect(statusText()).toBe('Salvo'), { timeout: 3000 });
  expect(puts).toHaveLength(1);
  expect(JSON.parse(JSON.parse(puts[0] ?? '{}').content).nodes).toHaveLength(1);
});

test('estado do salvamento: conflito mostra "Conflito"', async () => {
  const user = userEvent.setup();
  mockApi({ nodes: [] }, 409);
  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);
  await user.click(await screen.findByRole('button', { name: 'Novo card de texto' }));
  await screen.findByRole('dialog', {}, { timeout: 3000 });
  expect(statusText()).toBe('Conflito');
});

test('duplo clique no fundo cria um card sob o ponteiro, editando, sem gravar o estado de edição', async () => {
  const puts = mockApi({
    nodes: [{ id: 'n1', type: 'text', text: 'Existente', x: 0, y: 0, width: 200, height: 80 }],
  });
  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);
  await screen.findByText('Existente');
  const pane = document.querySelector('.react-flow__pane');
  if (!pane) throw new Error('sem painel');

  fireEvent.doubleClick(pane, { clientX: 600, clientY: 400 });
  const box = await screen.findByLabelText('Editar texto do card');
  expect(document.activeElement).toBe(box);
  expect(document.querySelectorAll('.react-flow__node')).toHaveLength(2);
  const created = [...document.querySelectorAll<HTMLElement>('.react-flow__node')].at(-1);
  // Card de 240×100 centrado no ponteiro (jsdom: zoom 1, sem deslocamento).
  expect(created?.style.transform).toBe('translate(480px, 350px)');

  fireEvent.change(box, { target: { value: 'Novo' } });
  fireEvent.blur(box);
  await waitFor(() => expect(puts).toHaveLength(1), { timeout: 3000 });
  const nodes = JSON.parse(puts[0]?.content ?? '{}').nodes;
  expect(nodes[1]).toMatchObject({ type: 'text', text: 'Novo' });
  expect(nodes[1]).not.toHaveProperty('editing');
  expect(nodes[1]).not.toHaveProperty('data');
});

test('duplo clique dentro de um card não cria outro card', async () => {
  mockApi({
    nodes: [{ id: 'n1', type: 'text', text: 'Existente', x: 0, y: 0, width: 200, height: 80 }],
  });
  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);
  fireEvent.doubleClick(await screen.findByRole('button', { name: 'Card de texto' }));
  expect(document.querySelectorAll('.react-flow__node')).toHaveLength(1);
});

test('cor do card: escolher grava color, "Sem cor" remove, e vale para toda a seleção', async () => {
  const user = userEvent.setup();
  const puts = mockApi({
    nodes: [
      { id: 'a', type: 'text', text: 'A', x: 0, y: 0, width: 200, height: 80 },
      { id: 'b', type: 'text', text: 'B', x: 300, y: 0, width: 200, height: 80 },
    ],
  });
  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);
  await screen.findByText('A');
  expect(screen.queryByRole('button', { name: 'Cor 4' })).toBeNull(); // sem seleção, sem seletor

  const [a, b] = [...document.querySelectorAll<HTMLElement>('.react-flow__node')];
  if (!a || !b) throw new Error('sem cards');
  fireEvent.click(a);
  // O React Flow lê a tecla pressionada (não o flag do evento) para acumular a seleção.
  await user.keyboard('{Control>}');
  fireEvent.click(b);
  await user.keyboard('{/Control}');
  await user.click(await screen.findByRole('button', { name: 'Cor 4' }));

  await waitFor(() => expect(puts).toHaveLength(1), { timeout: 3000 });
  const colors = (n: number) =>
    JSON.parse(puts[n]?.content ?? '{}').nodes.map((x: { color?: string }) => x.color);
  expect(colors(0)).toEqual(['4', '4']);
  expect(a.querySelector<HTMLElement>('.h-full')?.style.borderColor).not.toBe('');

  await user.click(screen.getByRole('button', { name: 'Sem cor' }));
  await waitFor(() => expect(puts).toHaveLength(2), { timeout: 3000 });
  expect(colors(1)).toEqual([undefined, undefined]);
});

const undoKeys = '{Control>}z{/Control}';
const redoKeys = '{Control>}{Shift>}z{/Shift}{/Control}';
const nodeCount = () => document.querySelectorAll('.react-flow__node').length;

test('desfazer e refazer: criar um card, Ctrl+Z remove, Ctrl+Shift+Z devolve; botões refletem a pilha', async () => {
  const user = userEvent.setup();
  mockApi({ nodes: [], edges: [] });
  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);
  const undo = await screen.findByRole('button', { name: 'Desfazer' });
  const redo = screen.getByRole('button', { name: 'Refazer' });
  expect((undo as HTMLButtonElement).disabled).toBe(true);
  expect((redo as HTMLButtonElement).disabled).toBe(true);

  await user.keyboard('t');
  await user.keyboard('{Escape}'); // sai da edição
  expect(nodeCount()).toBe(1);
  expect((undo as HTMLButtonElement).disabled).toBe(false);

  await user.keyboard(undoKeys);
  expect(nodeCount()).toBe(0);
  expect((redo as HTMLButtonElement).disabled).toBe(false);

  await user.keyboard(redoKeys);
  expect(nodeCount()).toBe(1);
  await user.click(undo);
  expect(nodeCount()).toBe(0);
  await user.click(redo);
  expect(nodeCount()).toBe(1);
});

test('desfazer devolve um card apagado com o Delete', async () => {
  const user = userEvent.setup();
  mockApi({
    nodes: [{ id: 'n1', type: 'text', text: 'Existente', x: 0, y: 0, width: 200, height: 80 }],
  });
  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);
  await screen.findByText('Existente');
  fireEvent.click(document.querySelector('.react-flow__node') as HTMLElement);
  await user.keyboard('{Delete}');
  await waitFor(() => expect(nodeCount()).toBe(0));

  await user.keyboard(undoKeys);
  expect(await screen.findByText('Existente')).toBeTruthy();
});

test('desfazer reverte a cor e o texto editado, e o atalho não age dentro do campo de texto', async () => {
  const user = userEvent.setup();
  const puts = mockApi({
    nodes: [{ id: 'n1', type: 'text', text: 'Antes', x: 0, y: 0, width: 200, height: 80 }],
  });
  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);
  await screen.findByText('Antes');
  const saved = (n: number) => JSON.parse(puts[n]?.content ?? '{}').nodes[0];

  fireEvent.click(document.querySelector('.react-flow__node') as HTMLElement);
  await user.click(await screen.findByRole('button', { name: 'Cor 4' }));
  await waitFor(() => expect(puts).toHaveLength(1), { timeout: 3000 });
  expect(saved(0).color).toBe('4');
  await user.keyboard(undoKeys);
  await waitFor(() => expect(puts).toHaveLength(2), { timeout: 3000 });
  expect(saved(1)).not.toHaveProperty('color');

  fireEvent.doubleClick(screen.getByRole('button', { name: 'Card de texto' }));
  const box = screen.getByLabelText('Editar texto do card');
  fireEvent.change(box, { target: { value: 'Depois' } });
  fireEvent.keyDown(box, { key: 'z', ctrlKey: true }); // dentro do campo é do navegador
  expect(box).toBeTruthy();
  fireEvent.blur(box);
  await waitFor(() => expect(puts).toHaveLength(3), { timeout: 3000 });
  expect(saved(2).text).toBe('Depois');

  await user.keyboard(undoKeys);
  await waitFor(() => expect(puts).toHaveLength(4), { timeout: 3000 });
  expect(saved(3).text).toBe('Antes');
});

test('usar a versão do disco num conflito zera o histórico', async () => {
  const user = userEvent.setup();
  mockApi({ nodes: [] }, 409);
  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);
  await user.click(await screen.findByRole('button', { name: 'Novo card de texto' }));
  await screen.findByRole('dialog', {}, { timeout: 3000 });
  await user.click(screen.getByRole('button', { name: 'Usar versão do disco' }));
  const undo = await screen.findByRole('button', { name: 'Desfazer' });
  expect((undo as HTMLButtonElement).disabled).toBe(true);
});

const key = (k: string) => `{Control>}${k}{/Control}`;
const twoLinked = {
  nodes: [
    { id: 'a', type: 'text', text: 'A', x: 0, y: 0, width: 200, height: 80 },
    { id: 'b', type: 'text', text: 'B', x: 300, y: 0, width: 200, height: 80 },
  ],
  edges: [{ id: 'e', fromNode: 'a', toNode: 'b', fromSide: 'right', toSide: 'left' }],
};

async function selectAllCards(user: ReturnType<typeof userEvent.setup>) {
  const [a, b] = [...document.querySelectorAll<HTMLElement>('.react-flow__node')];
  if (!a || !b) throw new Error('sem cards');
  fireEvent.click(a);
  await user.keyboard('{Control>}');
  fireEvent.click(b);
  await user.keyboard('{/Control}');
}

test('Ctrl+D duplica a seleção com as setas internas; Ctrl+Z desfaz a duplicação', async () => {
  const user = userEvent.setup();
  const puts = mockApi(twoLinked);
  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);
  await screen.findByText('A');
  await selectAllCards(user);

  await user.keyboard(key('d'));
  await waitFor(() => expect(puts).toHaveLength(1), { timeout: 3000 });
  const doc = JSON.parse(puts[0]?.content ?? '{}');
  expect(doc.nodes.map((n: { text: string }) => n.text)).toEqual(['A', 'B', 'A', 'B']);
  expect(new Set(doc.nodes.map((n: { id: string }) => n.id)).size).toBe(4);
  expect(doc.nodes[2]).toMatchObject({ x: 24, y: 24 });
  expect(doc.edges).toHaveLength(2);
  const copy = doc.edges[1];
  expect([copy.fromNode, copy.toNode]).toEqual([doc.nodes[2].id, doc.nodes[3].id]);

  await user.keyboard(key('z'));
  await waitFor(() => expect(puts).toHaveLength(2), { timeout: 3000 });
  expect(JSON.parse(puts[1]?.content ?? '{}').nodes).toHaveLength(2);
});

test('Ctrl+C e Ctrl+V colam em outro canvas na mesma sessão, com ids novos', async () => {
  const user = userEvent.setup();
  mockApi({
    nodes: [{ id: 'n1', type: 'text', text: 'Copiado', x: 40, y: 40, width: 200, height: 80 }],
  });
  const first = render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);
  await screen.findByText('Copiado');
  fireEvent.click(document.querySelector('.react-flow__node') as HTMLElement);
  await user.keyboard(key('c'));
  first.unmount();

  const puts = mockApi({ nodes: [], edges: [] });
  render(<CanvasView path="b.canvas" notes={[]} onOpenNote={vi.fn()} />);
  await screen.findByRole('button', { name: 'Novo card de texto' });
  await user.keyboard(key('v'));

  await waitFor(() => expect(puts).toHaveLength(1), { timeout: 3000 });
  const nodes = JSON.parse(puts[0]?.content ?? '{}').nodes;
  expect(nodes).toHaveLength(1);
  expect(nodes[0]).toMatchObject({ type: 'text', text: 'Copiado' });
  expect(nodes[0].id).not.toBe('n1');
});

test('Ctrl+C sem seleção não consome o atalho do navegador', async () => {
  mockApi({ nodes: [], edges: [] });
  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);
  await screen.findByRole('button', { name: 'Novo card de texto' });
  const copy = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, cancelable: true });
  window.dispatchEvent(copy);
  expect(copy.defaultPrevented).toBe(false);
});

test('estado do salvamento: selecionar depois de um erro não apaga o erro nem regrava; desfazer até o gravado limpa', async () => {
  const user = userEvent.setup();
  let puts = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== 'PUT') {
        return Response.json({ path: 'a.canvas', content: '{}', hash: 'h0', mtimeMs: 1 });
      }
      puts++;
      return Response.json({ error: 'boom' }, { status: 500 });
    }),
  );
  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);
  await screen.findByRole('button', { name: 'Novo card de texto' });

  await user.keyboard('t');
  await waitFor(() => expect(statusText()).toBe('Erro ao salvar'), { timeout: 3000 });
  expect(puts).toBe(1);

  await user.keyboard('{Escape}'); // sai da edição
  await user.keyboard('{Escape}'); // limpa a seleção: só muda `selected`
  await new Promise((r) => setTimeout(r, 800));
  expect(statusText()).toBe('Erro ao salvar');
  expect(puts).toBe(1); // nada regravou em silêncio

  await user.keyboard(undoKeys); // volta ao conteúdo que está gravado
  await waitFor(() => expect(statusText()).toBe('Salvo'));
});

test('estado do salvamento com timers falsos cobre os quatro estados e o aviso de saída', async () => {
  vi.useFakeTimers();
  const deferred: ((res: Response) => void)[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((_url: string, init?: RequestInit) => {
      if (init?.method !== 'PUT') {
        return Promise.resolve(
          Response.json({ path: 'a.canvas', content: '{}', hash: 'h0', mtimeMs: 1 }),
        );
      }
      return new Promise<Response>((resolve) => {
        deferred.push(resolve);
      });
    }),
  );

  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(statusText()).toBe('Salvo');

  fireEvent.keyDown(window, { key: 't' });
  expect(statusText()).toBe('Não salvo');

  await act(async () => {
    await vi.advanceTimersByTimeAsync(599);
  });
  expect(statusText()).toBe('Não salvo');
  expect(deferred).toHaveLength(0);

  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(statusText()).toBe('Salvando…');
  expect(deferred).toHaveLength(1);
  const unloadDuringSave = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(unloadDuringSave);
  expect(unloadDuringSave.defaultPrevented).toBe(true);

  await act(async () => {
    deferred[0]?.(Response.json({ error: 'boom' }, { status: 500 }));
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(statusText()).toBe('Erro ao salvar');

  fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
  await act(async () => {
    await Promise.resolve();
  });
  expect(statusText()).toBe('Salvando…');
  expect(deferred).toHaveLength(2);

  await act(async () => {
    deferred[1]?.(Response.json({ path: 'a.canvas', hash: 'h1', mtimeMs: 2 }));
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(statusText()).toBe('Salvo');
});

test('Ctrl+C com texto selecionado na página não engole a cópia nativa do navegador', async () => {
  mockApi({
    nodes: [{ id: 'n1', type: 'text', text: 'Texto copiável', x: 0, y: 0, width: 200, height: 80 }],
  });
  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);
  await screen.findByText('Texto copiável');
  fireEvent.click(document.querySelector('.react-flow__node') as HTMLElement);

  vi.spyOn(window, 'getSelection').mockReturnValue({
    toString: () => 'copiável',
  } as Selection);

  const event = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, cancelable: true });
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(false);
});

test('colagens seguidas no mesmo ponto deslocam cada cópia em 24 px para não empilhar', async () => {
  const user = userEvent.setup();
  const puts = mockApi({
    nodes: [{ id: 'n1', type: 'text', text: 'Original', x: 40, y: 40, width: 200, height: 80 }],
  });
  render(<CanvasView path="a.canvas" notes={[]} onOpenNote={vi.fn()} />);
  await screen.findByText('Original');
  fireEvent.click(document.querySelector('.react-flow__node') as HTMLElement);

  await user.keyboard(key('c'));
  await user.keyboard(key('v'));
  await user.keyboard(key('v'));

  await waitFor(() => expect(puts.length).toBeGreaterThanOrEqual(1), { timeout: 3000 });
  const doc = JSON.parse(puts.at(-1)?.content ?? '{}');
  expect(doc.nodes).toHaveLength(3);
  expect(doc.nodes[2].x - doc.nodes[1].x).toBe(24);
  expect(doc.nodes[2].y - doc.nodes[1].y).toBe(24);
});
