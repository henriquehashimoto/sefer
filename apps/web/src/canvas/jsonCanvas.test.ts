import { expect, test } from 'vitest';
import {
  CANVAS_COLORS,
  cloneCards,
  colorOf,
  fromFlow,
  newEdge,
  newNoteNode,
  newTextNode,
  parseCanvas,
  setEdgeRaw,
  setNodeRaw,
  toFlow,
} from './jsonCanvas.ts';

const DOC = {
  nodes: [
    { id: 'a', type: 'text', text: '# Oi', x: 10, y: 20, width: 200, height: 80, color: '2' },
    { id: 'g', type: 'group', label: 'Grupo', x: 0, y: 0, width: 500, height: 400 },
    { id: 'l', type: 'link', url: 'https://x.dev', x: 1, y: 2, width: 3, height: 4 },
  ],
  edges: [{ id: 'e', fromNode: 'a', toNode: 'l', fromSide: 'right', toSide: 'left', label: 'vai' }],
  extra: { keep: true },
};

test('ida e volta sem perda, incluindo nós de tipos ainda não suportados e campos extras', () => {
  const { nodes, edges } = toFlow(parseCanvas(JSON.stringify(DOC)));
  expect(nodes.map((n) => n.type)).toEqual(['text', 'other', 'other']);
  expect(nodes[0]?.position).toEqual({ x: 10, y: 20 });
  expect(JSON.parse(fromFlow(parseCanvas(JSON.stringify(DOC)), nodes, edges))).toEqual(DOC);
});

test('mover, redimensionar e editar texto aparecem no documento salvo', () => {
  const doc = parseCanvas(JSON.stringify(DOC));
  const { nodes, edges } = toFlow(doc);
  const [first, ...rest] = nodes;
  if (!first) throw new Error('sem nós');
  const moved = {
    ...first,
    position: { x: 50, y: 60 },
    width: 300,
    height: 120,
    data: { raw: { ...first.data.raw, text: 'novo' } },
  };
  const out = JSON.parse(fromFlow(doc, [moved, ...rest], edges));
  expect(out.nodes[0]).toMatchObject({ x: 50, y: 60, width: 300, height: 120, text: 'novo' });
  expect(out.nodes[0].color).toBe('2');
});

test('nó novo vira texto e nó removido some do documento', () => {
  const doc = parseCanvas(JSON.stringify(DOC));
  const { nodes, edges } = toFlow(doc);
  const created = newTextNode({ x: 5, y: 6 });
  const out = JSON.parse(fromFlow(doc, [...nodes.slice(1), created], edges));
  expect(out.nodes.map((n: { id: string }) => n.id)).toEqual(['g', 'l', created.id]);
  expect(out.nodes[2]).toMatchObject({ type: 'text', x: 5, y: 6, text: '' });
});

test('parseCanvas aceita arquivo sem nodes/edges', () => {
  expect(parseCanvas('{}')).toEqual({ nodes: [], edges: [] });
});

test('nova seta guarda os lados do encaixe e persiste rótulo e cor', () => {
  const doc = parseCanvas(JSON.stringify(DOC));
  const { nodes, edges } = toFlow(doc);
  const created = newEdge({
    source: 'a',
    target: 'g',
    sourceHandle: 'bottom',
    targetHandle: 'top',
  });
  const labeled = setEdgeRaw(created, { label: 'depois', color: '4' });
  const out = JSON.parse(fromFlow(doc, nodes, [...edges, labeled]));
  expect(out.edges[1]).toEqual({
    id: created.id,
    fromNode: 'a',
    toNode: 'g',
    fromSide: 'bottom',
    toSide: 'top',
    label: 'depois',
    color: '4',
  });
  expect(CANVAS_COLORS['4']).toBeTruthy();
});

test('limpar rótulo e cor remove os campos do arquivo', () => {
  const doc = parseCanvas(JSON.stringify(DOC));
  const { nodes, edges } = toFlow(doc);
  const [edge] = edges;
  if (!edge) throw new Error('sem aresta');
  const cleared = setEdgeRaw(edge, { label: '', color: undefined });
  const out = JSON.parse(fromFlow(doc, nodes, [cleared]));
  expect(out.edges[0]).not.toHaveProperty('label');
  expect(out.edges[0]).not.toHaveProperty('color');
});

test('nó de arquivo .md vira card de nota; outros arquivos ficam como placeholder', () => {
  const doc = parseCanvas(
    JSON.stringify({
      nodes: [
        { id: 'n', type: 'file', file: 'Projetos/Sefer.md', x: 0, y: 0, width: 300, height: 160 },
        { id: 'i', type: 'file', file: 'foto.png', x: 0, y: 0, width: 300, height: 160 },
      ],
    }),
  );
  expect(toFlow(doc).nodes.map((n) => n.type)).toEqual(['note', 'other']);
});

test('adicionar nota cria nó file com o caminho do vault', () => {
  const doc = parseCanvas('{}');
  const created = newNoteNode('Ideias/Fluxo.md', { x: 1, y: 2 });
  const out = JSON.parse(fromFlow(doc, [created], []));
  expect(out.nodes[0]).toMatchObject({ type: 'file', file: 'Ideias/Fluxo.md', x: 1, y: 2 });
});

test('seta sem lados no arquivo continua sem lados depois de salvar', () => {
  const doc = parseCanvas(
    JSON.stringify({
      nodes: [
        { id: 'a', type: 'text', text: '', x: 0, y: 0, width: 10, height: 10 },
        { id: 'b', type: 'text', text: '', x: 50, y: 0, width: 10, height: 10 },
      ],
      edges: [{ id: 'e', fromNode: 'a', toNode: 'b' }],
    }),
  );
  const { nodes, edges } = toFlow(doc);
  expect(edges[0]).toMatchObject({ sourceHandle: 'right', targetHandle: 'left' });
  expect(JSON.parse(fromFlow(doc, nodes, edges)).edges[0]).toEqual({
    id: 'e',
    fromNode: 'a',
    toNode: 'b',
  });
});

test('colorOf resolve 1 a 6 e hex; qualquer outra coisa não vira CSS', () => {
  expect(colorOf('4')).toBe(CANVAS_COLORS['4']);
  expect(colorOf('#ff00aa')).toBe('#ff00aa');
  expect(colorOf('#abc')).toBe('#abc');
  expect(colorOf('7')).toBeUndefined();
  expect(colorOf('red; background: url(x)')).toBeUndefined();
  expect(colorOf(undefined)).toBeUndefined();
  expect(colorOf(4)).toBeUndefined();
});

test('setNodeRaw grava e remove a cor sem tocar nos outros campos do nó', () => {
  const { nodes } = toFlow(parseCanvas(JSON.stringify({ nodes: [DOC.nodes[0]], edges: [] })));
  const node = nodes[0];
  if (!node) throw new Error('sem nó');

  const blue = setNodeRaw(node, { color: '5' });
  expect(blue.data.raw).toMatchObject({ id: 'a', text: '# Oi', color: '5', x: 10 });
  expect(setNodeRaw(blue, { color: undefined }).data.raw).not.toHaveProperty('color');
  // hex vindo do Obsidian sobrevive ao salvar sem ser tocado
  const hex = parseCanvas(
    JSON.stringify({ nodes: [{ ...DOC.nodes[0], color: '#123456' }], edges: [] }),
  );
  const flow = toFlow(hex);
  expect(JSON.parse(fromFlow(hex, flow.nodes, flow.edges)).nodes[0].color).toBe('#123456');
});

test('cloneCards gera ids novos, remapeia as setas internas e preserva os campos do nó', () => {
  const { nodes, edges } = toFlow(parseCanvas(JSON.stringify(DOC)));
  const picked = nodes.filter((n) => n.id === 'a' || n.id === 'l');
  const copy = cloneCards(picked, edges, { x: 24, y: 24 });

  expect(copy.nodes).toHaveLength(2);
  expect(copy.nodes.every((n) => n.selected)).toBe(true);
  const ids = copy.nodes.map((n) => n.id);
  expect(ids).not.toContain('a');
  expect(new Set(ids).size).toBe(2);
  // raw acompanha o id e a posição, e mantém o que o Sefer não edita (cor, url)
  expect(copy.nodes[0]?.data.raw).toMatchObject({
    id: ids[0],
    x: 34,
    y: 44,
    color: '2',
    text: '# Oi',
  });
  expect(copy.nodes[1]?.data.raw).toMatchObject({ id: ids[1], url: 'https://x.dev' });
  expect(copy.nodes[0]?.position).toEqual({ x: 34, y: 44 });

  expect(copy.edges).toHaveLength(1);
  const [edge] = copy.edges;
  expect(edge?.id).not.toBe('e');
  expect([edge?.source, edge?.target]).toEqual(ids);
  expect(edge?.data?.raw).toMatchObject({
    id: edge?.id,
    fromNode: ids[0],
    toNode: ids[1],
    fromSide: 'right',
    label: 'vai',
  });
});

test('cloneCards descarta a seta que tem só uma ponta entre os cards copiados', () => {
  const { nodes, edges } = toFlow(parseCanvas(JSON.stringify(DOC)));
  const copy = cloneCards(
    nodes.filter((n) => n.id === 'a'),
    edges,
    { x: 0, y: 0 },
  );
  expect(copy.nodes).toHaveLength(1);
  expect(copy.edges).toHaveLength(0);
});
