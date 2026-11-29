import { expect, test } from 'vitest';
import type { GraphData, GraphNode } from '../api.ts';
import {
  type ColorGroup,
  DEFAULT_GRAPH_FILTERS,
  extractFolders,
  extractGraphTags,
  filterGraph,
  resolveNodeColor,
} from './filter.ts';

const SAMPLE: GraphData = {
  nodes: [
    {
      id: 'Bem-vindo.md',
      label: 'Bem-vindo',
      path: 'Bem-vindo.md',
      folder: '',
      tags: ['sefer', 'dica'],
      exists: true,
      degree: 2,
      eventId: null,
    },
    {
      id: 'Projetos/Sefer.md',
      label: 'Sefer',
      path: 'Projetos/Sefer.md',
      folder: 'Projetos',
      tags: ['sefer/v2', 'projeto'],
      exists: true,
      degree: 1,
      eventId: null,
    },
    {
      id: 'Receitas/Pao.md',
      label: 'Pão de Queijo',
      path: 'Receitas/Pao.md',
      folder: 'Receitas',
      tags: ['culinaria'],
      exists: true,
      degree: 0,
      eventId: null,
    },
    {
      id: 'LigadaSoAFantasma.md',
      label: 'Ligada Só A Fantasma',
      path: 'LigadaSoAFantasma.md',
      folder: '',
      tags: [],
      exists: true,
      degree: 1,
      eventId: null,
    },
    {
      id: 'unresolved:ideia futura',
      label: 'Ideia Futura',
      path: null,
      folder: '',
      tags: [],
      exists: false,
      degree: 1,
      eventId: null,
    },
  ],
  edges: [
    { source: 'Bem-vindo.md', target: 'Projetos/Sefer.md' },
    { source: 'LigadaSoAFantasma.md', target: 'unresolved:ideia futura' },
  ],
};

test('filterGraph filtra por texto sem acentos, pasta, tag, órfãos pós-filtro e não criados', () => {
  const byQuery = filterGraph(SAMPLE, { ...DEFAULT_GRAPH_FILTERS, query: 'pao' });
  expect(byQuery.nodes.map((n) => n.id)).toEqual(['Receitas/Pao.md']);
  expect(byQuery.edges).toEqual([]);

  const byFolder = filterGraph(SAMPLE, { ...DEFAULT_GRAPH_FILTERS, folder: 'Projetos' });
  expect(byFolder.nodes.map((n) => n.id)).toEqual(['Projetos/Sefer.md']);
  expect(byFolder.edges).toEqual([]);

  const byTag = filterGraph(SAMPLE, { ...DEFAULT_GRAPH_FILTERS, tag: 'sefer' });
  expect(byTag.nodes.map((n) => n.id)).toEqual(['Bem-vindo.md', 'Projetos/Sefer.md']);
  expect(byTag.edges).toEqual([{ source: 'Bem-vindo.md', target: 'Projetos/Sefer.md' }]);

  // Ocultar órfãos + ocultar não criados também remove nota que ficou órfã após perder o link fantasma
  const noOrphansNoGhosts = filterGraph(SAMPLE, {
    ...DEFAULT_GRAPH_FILTERS,
    showOrphans: false,
    showUnresolved: false,
  });
  expect(noOrphansNoGhosts.nodes.map((n) => n.id)).toEqual(['Bem-vindo.md', 'Projetos/Sefer.md']);
  expect(noOrphansNoGhosts.edges).toEqual([
    { source: 'Bem-vindo.md', target: 'Projetos/Sefer.md' },
  ]);
});

test('extractFolders e extractGraphTags retornam listas ordenadas e únicas', () => {
  expect(extractFolders(SAMPLE.nodes)).toEqual(['Projetos', 'Receitas']);
  expect(extractGraphTags(SAMPLE.nodes)).toEqual([
    'culinaria',
    'dica',
    'projeto',
    'sefer',
    'sefer/v2',
  ]);
});

test('resolveNodeColor aplica tag: (com espaço), #tag, path:, texto livre só em título/caminho e precedência', () => {
  const defaults = { nodeDefault: '#666', nodeUnresolved: '#aaa', nodeEvent: '#0f766e' };
  const groups: ColorGroup[] = [
    { id: '1', query: 'path:Projetos', color: '#111111' },
    { id: '2', query: 'tag: sefer', color: '#222222' },
    { id: '3', query: '#culinaria', color: '#333333' },
    { id: '4', query: 'futur', color: '#444444' },
  ];

  const byId = (id: string) => SAMPLE.nodes.find((n) => n.id === id) as GraphNode;

  expect(resolveNodeColor(byId('Projetos/Sefer.md'), groups, defaults)).toBe('#111111');
  expect(resolveNodeColor(byId('Bem-vindo.md'), groups, defaults)).toBe('#222222');
  expect(resolveNodeColor(byId('Receitas/Pao.md'), groups, defaults)).toBe('#333333');
  expect(resolveNodeColor(byId('unresolved:ideia futura'), groups, defaults)).toBe('#444444');

  // Regra de texto livre não casa tag (só título/caminho)
  expect(
    resolveNodeColor(
      byId('Bem-vindo.md'),
      [{ id: 'x', query: 'dica', color: '#999999' }],
      defaults,
    ),
  ).toBe('#666');

  expect(resolveNodeColor(byId('Bem-vindo.md'), [], defaults)).toBe('#666');
  expect(resolveNodeColor(byId('unresolved:ideia futura'), [], defaults)).toBe('#aaa');
});

test('filterGraph oculta notas de eventos e limpa arestas quando showEventNotes é false', () => {
  const eventNode: GraphNode = {
    id: 'Eventos/2026-11-28 - Reuniao.md',
    label: 'Reunião',
    path: 'Eventos/2026-11-28 - Reuniao.md',
    folder: 'Eventos',
    tags: [],
    exists: true,
    degree: 1,
    eventId: 'reuniao',
  };
  const dailyNode: GraphNode = {
    id: 'Daily/2026-11-28.md',
    label: '2026-11-28',
    path: 'Daily/2026-11-28.md',
    folder: 'Daily',
    tags: [],
    exists: true,
    degree: 1,
    eventId: null,
  };
  const data: GraphData = {
    nodes: [eventNode, dailyNode],
    edges: [{ source: eventNode.id, target: dailyNode.id }],
  };

  expect(filterGraph(data, DEFAULT_GRAPH_FILTERS).nodes.map((n) => n.id)).toEqual([
    eventNode.id,
    dailyNode.id,
  ]);

  const withoutEvents = filterGraph(data, { ...DEFAULT_GRAPH_FILTERS, showEventNotes: false });
  expect(withoutEvents.nodes.map((n) => n.id)).toEqual([dailyNode.id]);
  expect(withoutEvents.edges).toEqual([]);

  const withoutEventsOrOrphans = filterGraph(data, {
    ...DEFAULT_GRAPH_FILTERS,
    showEventNotes: false,
    showOrphans: false,
  });
  expect(withoutEventsOrOrphans.nodes).toEqual([]);
  expect(withoutEventsOrOrphans.edges).toEqual([]);
});

test('resolveNodeColor usa nodeEvent por padrão e respeita precedência de grupos com type:event', () => {
  const defaults = { nodeDefault: '#666', nodeUnresolved: '#aaa', nodeEvent: '#0f766e' };
  const eventNode: GraphNode = {
    id: 'Eventos/2026-11-28 - Reuniao.md',
    label: 'Reunião',
    path: 'Eventos/2026-11-28 - Reuniao.md',
    folder: 'Eventos',
    tags: ['trabalho'],
    exists: true,
    degree: 1,
    eventId: 'reuniao',
  };
  const normalNode = SAMPLE.nodes[0] as GraphNode;

  expect(resolveNodeColor(eventNode, [], defaults)).toBe('#0f766e');
  expect(
    resolveNodeColor(normalNode, [{ id: '1', query: 'type:event', color: '#be123c' }], defaults),
  ).toBe('#666');
  expect(
    resolveNodeColor(eventNode, [{ id: '1', query: 'type:event', color: '#be123c' }], defaults),
  ).toBe('#be123c');
  expect(
    resolveNodeColor(eventNode, [{ id: '1', query: 'type: event', color: '#be123c' }], defaults),
  ).toBe('#be123c');
  expect(
    resolveNodeColor(
      eventNode,
      [
        { id: '1', query: 'tag:trabalho', color: '#1d4ed8' },
        { id: '2', query: 'type:event', color: '#be123c' },
      ],
      defaults,
    ),
  ).toBe('#1d4ed8');
});
