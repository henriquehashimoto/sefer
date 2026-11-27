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
    },
    {
      id: 'Projetos/Sefer.md',
      label: 'Sefer',
      path: 'Projetos/Sefer.md',
      folder: 'Projetos',
      tags: ['sefer/v2', 'projeto'],
      exists: true,
      degree: 1,
    },
    {
      id: 'Receitas/Pao.md',
      label: 'Pão de Queijo',
      path: 'Receitas/Pao.md',
      folder: 'Receitas',
      tags: ['culinaria'],
      exists: true,
      degree: 0,
    },
    {
      id: 'unresolved:ideia futura',
      label: 'Ideia Futura',
      path: null,
      folder: '',
      tags: [],
      exists: false,
      degree: 1,
    },
  ],
  edges: [
    { source: 'Bem-vindo.md', target: 'Projetos/Sefer.md', isEmbed: false },
    { source: 'Bem-vindo.md', target: 'unresolved:ideia futura', isEmbed: false },
  ],
};

test('filterGraph filtra por texto sem acentos, pasta, tag, órfãos e não criados', () => {
  // Busca sem acento no título
  const byQuery = filterGraph(SAMPLE, { ...DEFAULT_GRAPH_FILTERS, query: 'pao' });
  expect(byQuery.nodes.map((n) => n.id)).toEqual(['Receitas/Pao.md']);
  expect(byQuery.edges).toEqual([]);

  // Busca por pasta
  const byFolder = filterGraph(SAMPLE, { ...DEFAULT_GRAPH_FILTERS, folder: 'Projetos' });
  expect(byFolder.nodes.map((n) => n.id)).toEqual(['Projetos/Sefer.md']);
  expect(byFolder.edges).toEqual([]);

  // Busca por tag inclui subtags (sefer casa sefer e sefer/v2) e mantém aresta entre ambos
  const byTag = filterGraph(SAMPLE, { ...DEFAULT_GRAPH_FILTERS, tag: 'sefer' });
  expect(byTag.nodes.map((n) => n.id)).toEqual(['Bem-vindo.md', 'Projetos/Sefer.md']);
  expect(byTag.edges).toEqual([
    { source: 'Bem-vindo.md', target: 'Projetos/Sefer.md', isEmbed: false },
  ]);

  // Ocultar órfãos remove Receitas/Pao.md
  const noOrphans = filterGraph(SAMPLE, { ...DEFAULT_GRAPH_FILTERS, showOrphans: false });
  expect(noOrphans.nodes.map((n) => n.id)).not.toContain('Receitas/Pao.md');

  // Ocultar não criados remove unresolved:ideia futura e sua aresta
  const noUnresolved = filterGraph(SAMPLE, { ...DEFAULT_GRAPH_FILTERS, showUnresolved: false });
  expect(noUnresolved.nodes.map((n) => n.id)).not.toContain('unresolved:ideia futura');
  expect(noUnresolved.edges).toEqual([
    { source: 'Bem-vindo.md', target: 'Projetos/Sefer.md', isEmbed: false },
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

test('resolveNodeColor aplica tag:, #tag, path:, texto livre e respeita precedência', () => {
  const defaults = { nodeDefault: '#666', nodeUnresolved: '#aaa' };
  const groups: ColorGroup[] = [
    { id: '1', query: 'path:Projetos', color: '#111111' },
    { id: '2', query: 'tag:sefer', color: '#222222' },
    { id: '3', query: '#culinaria', color: '#333333' },
    { id: '4', query: 'futur', color: '#444444' },
  ];

  const byId = (id: string) => SAMPLE.nodes.find((n) => n.id === id) as GraphNode;

  // Projetos/Sefer.md casa path:Projetos (1ª) e tag:sefer (2ª) -> 1ª vence
  expect(resolveNodeColor(byId('Projetos/Sefer.md'), groups, defaults)).toBe('#111111');
  // Bem-vindo.md casa tag:sefer
  expect(resolveNodeColor(byId('Bem-vindo.md'), groups, defaults)).toBe('#222222');
  // Receitas/Pao.md casa #culinaria
  expect(resolveNodeColor(byId('Receitas/Pao.md'), groups, defaults)).toBe('#333333');
  // Texto livre casa Ideia Futura
  expect(resolveNodeColor(byId('unresolved:ideia futura'), groups, defaults)).toBe('#444444');
  // Sem regras, cai no default correto
  expect(resolveNodeColor(byId('Bem-vindo.md'), [], defaults)).toBe('#666');
  expect(resolveNodeColor(byId('unresolved:ideia futura'), [], defaults)).toBe('#aaa');
});
