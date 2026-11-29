import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  cleanup();
  vi.unstubAllGlobals();
});

function mockApi(initial: object, putStatus = 200) {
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
  render(<CanvasView path="a.canvas" />);

  expect(await screen.findByText('Existente')).toBeTruthy();
  expect(puts).toHaveLength(0); // abrir não grava

  await user.click(screen.getByRole('button', { name: 'Novo card de texto' }));
  const cards = await screen.findAllByRole('button', { name: 'Card de texto' });
  const created = cards.at(-1);
  if (!created) throw new Error('card não criado');
  // fireEvent: o d3-drag do React Flow quebra com mousedown sintético do user-event no jsdom.
  fireEvent.doubleClick(created);
  const box = screen.getByLabelText('Editar texto do card');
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
  render(<CanvasView path="a.canvas" />);
  await screen.findByText('Local');

  await user.click(screen.getByRole('button', { name: 'Novo card de texto' }));
  await screen.findByRole('dialog', {}, { timeout: 3000 });
  await user.click(screen.getByRole('button', { name: 'Usar versão do disco' }));
  await waitFor(() => expect(screen.queryByText('Local')).toBeNull());
  expect(screen.queryByRole('dialog')).toBeNull();
});
