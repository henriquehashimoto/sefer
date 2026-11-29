import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import type { GraphData, GraphNode } from '../api.ts';

vi.mock('./GraphCanvas.tsx', () => ({
  GraphCanvas: ({
    data,
    getNodeColor,
    onSelectNode,
    testId,
  }: {
    data: GraphData;
    getNodeColor?: (
      node: GraphNode,
      palette: { nodeDefault: string; nodeUnresolved: string; nodeEvent: string },
    ) => string;
    onSelectNode: (node: GraphNode) => void;
    testId?: string;
  }) => (
    <div data-testid={testId ?? 'graph-canvas'}>
      {data.nodes.map((node) => (
        <button
          key={node.id}
          type="button"
          data-node-color={
            getNodeColor?.(node, {
              nodeDefault: '#666',
              nodeUnresolved: '#aaa',
              nodeEvent: '#0f766e',
            }) ?? ''
          }
          onClick={() => onSelectNode(node)}
        >
          {node.label}
        </button>
      ))}
    </div>
  ),
}));

import {
  clearLegacyGraphGroups,
  GlobalGraphView,
  resolveInitialGraphGroups,
} from './GlobalGraphView.tsx';
import { LocalGraphWidget } from './LocalGraphWidget.tsx';

const GRAPH_PAYLOAD: GraphData = {
  nodes: [
    {
      id: 'Bem-vindo.md',
      label: 'Bem-vindo',
      path: 'Bem-vindo.md',
      folder: '',
      tags: ['sefer'],
      exists: true,
      degree: 1,
      eventId: null,
    },
    {
      id: 'unresolved:futuro',
      label: 'Futuro',
      path: null,
      folder: '',
      tags: [],
      exists: false,
      degree: 1,
      eventId: null,
    },
  ],
  edges: [{ source: 'Bem-vindo.md', target: 'unresolved:futuro' }],
};

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

function mockGraphFetch(payload: GraphData) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    ),
  );
}

test('GlobalGraphView navega em nó existente, cria nó fantasma, reordena e remove grupos de cores', async () => {
  mockGraphFetch(GRAPH_PAYLOAD);
  const user = userEvent.setup();
  const onSelectNote = vi.fn();
  const onCreateNote = vi.fn();

  render(<GlobalGraphView onSelectNote={onSelectNote} onCreateNote={onCreateNote} />);

  const existingBtn = await screen.findByRole('button', { name: 'Bem-vindo' });
  await user.click(existingBtn);
  expect(onSelectNote).toHaveBeenCalledWith('Bem-vindo.md');

  await user.click(screen.getByRole('button', { name: 'Futuro' }));
  expect(onCreateNote).toHaveBeenCalledWith('Futuro');

  // Adiciona dois grupos, reordena prioridade e verifica cor aplicada no nó
  await user.click(screen.getByRole('button', { name: 'Novo grupo' }));
  await user.type(screen.getByLabelText('Regra do grupo 1'), 'tag:sefer');
  expect(existingBtn.getAttribute('data-node-color')).toBe('#b45309');

  await user.click(screen.getByRole('button', { name: 'Novo grupo' }));
  await user.type(screen.getByLabelText('Regra do grupo 2'), 'Bem-vindo');
  // Grupo 1 ainda tem prioridade
  expect(existingBtn.getAttribute('data-node-color')).toBe('#b45309');

  // Sobe grupo 2 para posição 1 -> agora a cor do grupo 2 (#0f766e) vence
  await user.click(screen.getByRole('button', { name: 'Subir grupo 2' }));
  expect(existingBtn.getAttribute('data-node-color')).toBe('#0f766e');

  // Remove grupo 1 -> volta para #b45309
  await user.click(screen.getByRole('button', { name: 'Remover grupo 1' }));
  expect(existingBtn.getAttribute('data-node-color')).toBe('#b45309');
});

test('LocalGraphWidget exibe estado vazio, recolhe/expande e navega em vizinhos ignorando o nó atual', async () => {
  const user = userEvent.setup();
  const onSelectNote = vi.fn();
  const onCreateNote = vi.fn();

  // Sem conexões (apenas o nó central)
  mockGraphFetch({
    nodes: [GRAPH_PAYLOAD.nodes[0] as GraphNode],
    edges: [],
  });

  const { rerender } = render(
    <LocalGraphWidget
      activePath="Bem-vindo.md"
      revision={0}
      onSelectNote={onSelectNote}
      onCreateNote={onCreateNote}
    />,
  );

  expect(await screen.findByTestId('local-graph-empty')).toBeTruthy();

  // Recolher e reabrir
  await user.click(screen.getByRole('button', { name: 'Grafo local' }));
  expect(screen.queryByTestId('local-graph-empty')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Grafo local' }));

  // Com vizinhos
  mockGraphFetch(GRAPH_PAYLOAD);
  rerender(
    <LocalGraphWidget
      activePath="Bem-vindo.md"
      revision={1}
      onSelectNote={onSelectNote}
      onCreateNote={onCreateNote}
    />,
  );

  await user.click(await screen.findByRole('button', { name: 'Bem-vindo' }));
  expect(onSelectNote).not.toHaveBeenCalled();

  await user.click(screen.getByRole('button', { name: 'Futuro' }));
  expect(onCreateNote).toHaveBeenCalledWith('Futuro');
});

test('resolveInitialGraphGroups preserves legacy localStorage until clearLegacyGraphGroups is called', () => {
  const legacy = [{ id: 'legacy-1', query: 'tag:sefer', color: '#b45309' }];
  window.localStorage.setItem('sefer.graph.groups', JSON.stringify(legacy));

  // Vault has no graphGroups configured yet -> returns legacy without erasing before save succeeds
  const migrated = resolveInitialGraphGroups(undefined);
  expect(migrated).toEqual({ groups: legacy, shouldPersist: true });
  expect(window.localStorage.getItem('sefer.graph.groups')).not.toBeNull();

  clearLegacyGraphGroups();
  expect(window.localStorage.getItem('sefer.graph.groups')).toBeNull();

  // Vault already configured (even empty array) -> does not re-import localStorage
  window.localStorage.setItem('sefer.graph.groups', JSON.stringify(legacy));
  const kept = resolveInitialGraphGroups([]);
  expect(kept).toEqual({ groups: [], shouldPersist: false });
});

test('GlobalGraphView notifies parent callback when graph color groups change', async () => {
  mockGraphFetch(GRAPH_PAYLOAD);
  const user = userEvent.setup();
  const onGroupsChange = vi.fn();

  render(
    <GlobalGraphView
      groups={[]}
      onGroupsChange={onGroupsChange}
      onSelectNote={vi.fn()}
      onCreateNote={vi.fn()}
    />,
  );

  await screen.findByRole('button', { name: 'Bem-vindo' });
  await user.click(screen.getByRole('button', { name: 'Novo grupo' }));
  expect(onGroupsChange).toHaveBeenCalledWith([
    expect.objectContaining({ query: '', color: '#b45309' }),
  ]);
});
