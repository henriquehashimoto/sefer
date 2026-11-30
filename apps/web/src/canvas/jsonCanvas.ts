import type { Connection, Edge, Node } from '@xyflow/react';

// JSON Canvas (jsoncanvas.org). Guardamos o nó/aresta original em `raw` para não perder
// campos que o Sefer ainda não edita (cor, grupos, links, lados das setas, extras do Obsidian).
export type CanvasNodeRaw = {
  id: string;
  type: 'text' | 'file' | 'link' | 'group';
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  [key: string]: unknown;
};
export type CanvasEdgeRaw = {
  id: string;
  fromNode: string;
  toNode: string;
  [key: string]: unknown;
};
export type CanvasDoc = { nodes: CanvasNodeRaw[]; edges: CanvasEdgeRaw[]; [key: string]: unknown };

// Cores 1 a 6 do JSON Canvas (mesmas do Obsidian).
export const CANVAS_COLORS: Record<string, string> = {
  '1': '#fb464c',
  '2': '#e9973f',
  '3': '#e0de71',
  '4': '#44cf6e',
  '5': '#53dfdd',
  '6': '#a882ff',
};

// `editing` é só estado de interface (card recém-criado abre em edição): nunca vai para o arquivo.
// Cor de nó ou aresta: "1" a "6" ou hex. Só isso vira CSS, porque o valor vem do arquivo.
export function colorOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (Object.hasOwn(CANVAS_COLORS, value)) return CANVAS_COLORS[value];
  return /^#[0-9a-f]{3,8}$/i.test(value) ? value : undefined;
}

export type FlowNode = Node<{ raw: CanvasNodeRaw; editing?: boolean }, 'text' | 'note' | 'other'>;
export type FlowEdge = Edge<{ raw: CanvasEdgeRaw }>;

export function parseCanvas(content: string): CanvasDoc {
  const doc = JSON.parse(content) as Partial<CanvasDoc>;
  return { ...doc, nodes: doc.nodes ?? [], edges: doc.edges ?? [] };
}

const newId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 16);

function newNode(
  type: FlowNode['type'],
  extra: Partial<CanvasNodeRaw> & Pick<CanvasNodeRaw, 'type'>,
  at: { x: number; y: number },
  size: { width: number; height: number },
): FlowNode {
  const raw: CanvasNodeRaw = { id: newId(), x: at.x, y: at.y, ...size, ...extra };
  return { id: raw.id, type, position: at, ...size, data: { raw } };
}

const TEXT_SIZE = { width: 240, height: 100 };

export const newTextNode = (at: { x: number; y: number }) =>
  newNode('text', { type: 'text', text: '' }, at, TEXT_SIZE);

export const newNoteNode = (file: string, at: { x: number; y: number }) =>
  newNode('note', { type: 'file', file }, at, { width: 300, height: 160 });

const isNoteFile = (raw: CanvasNodeRaw) =>
  raw.type === 'file' && typeof raw.file === 'string' && /\.md$/i.test(raw.file);

export function newEdge(
  c: Pick<Connection, 'source' | 'target' | 'sourceHandle' | 'targetHandle'>,
): FlowEdge {
  const raw: CanvasEdgeRaw = { id: newId(), fromNode: c.source, toNode: c.target };
  // Os lados escolhidos entram no arquivo; setas antigas sem lados não são alteradas ao salvar.
  if (c.sourceHandle) raw.fromSide = c.sourceHandle;
  if (c.targetHandle) raw.toSide = c.targetHandle;
  return {
    id: raw.id,
    source: c.source,
    target: c.target,
    sourceHandle: c.sourceHandle,
    targetHandle: c.targetHandle,
    data: { raw },
  };
}

// Cópia dos cards com ids novos, deslocada por `delta`. Leva junto as setas entre eles;
// seta com uma ponta fora da cópia seria inválida no JSON Canvas e é descartada.
export function cloneCards(
  nodes: FlowNode[],
  edges: FlowEdge[],
  delta: { x: number; y: number },
): { nodes: FlowNode[]; edges: FlowEdge[] } {
  const ids = new Map(nodes.map((n) => [n.id, newId()]));
  return {
    nodes: nodes.map((n) => {
      const id = ids.get(n.id) ?? n.id;
      const position = { x: n.position.x + delta.x, y: n.position.y + delta.y };
      const raw = { ...n.data.raw, id, x: Math.round(position.x), y: Math.round(position.y) };
      return { ...n, id, position, selected: true, dragging: false, data: { raw } };
    }),
    edges: edges.flatMap((e) => {
      const source = ids.get(e.source);
      const target = ids.get(e.target);
      if (!source || !target) return [];
      const id = newId();
      const raw = { ...e.data?.raw, id, fromNode: source, toNode: target };
      return [{ ...e, id, source, target, selected: false, data: { raw } }];
    }),
  };
}

// Valor vazio ou undefined remove o campo do arquivo.
function patchRaw(raw: Record<string, unknown>, patch: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(patch)) {
    if (value) raw[key] = value;
    else delete raw[key];
  }
}

const OPPOSITE: Record<string, string> = {
  top: 'bottom',
  right: 'left',
  bottom: 'top',
  left: 'right',
};
export const oppositeSide = (side: string) => OPPOSITE[side] ?? 'left';

// Card de texto novo, em edição, ligado a `from` por uma seta que termina em `at`:
// o encaixe do lado oposto ao de origem fica exatamente no ponteiro.
export function newLinkedTextNode(
  from: { nodeId: string; side: string },
  at: { x: number; y: number },
): { node: FlowNode; edge: FlowEdge } {
  const toSide = oppositeSide(from.side);
  const { width, height } = TEXT_SIZE;
  const position = {
    left: { x: at.x, y: at.y - height / 2 },
    right: { x: at.x - width, y: at.y - height / 2 },
    top: { x: at.x - width / 2, y: at.y },
    bottom: { x: at.x - width / 2, y: at.y - height },
  }[toSide] ?? { x: at.x, y: at.y };
  const text = newTextNode(position);
  const node = { ...text, data: { ...text.data, editing: true } };
  const edge = newEdge({
    source: from.nodeId,
    target: node.id,
    sourceHandle: from.side,
    targetHandle: toSide,
  });
  return { node, edge };
}

// Atualiza campos da aresta.
export function setEdgeRaw(edge: FlowEdge, patch: { label?: string; color?: string }): FlowEdge {
  const raw: CanvasEdgeRaw = {
    id: edge.id,
    fromNode: edge.source,
    toNode: edge.target,
    ...edge.data?.raw,
  };
  patchRaw(raw, patch);
  return { ...edge, data: { raw } };
}

export function setNodeRaw(node: FlowNode, patch: { color?: string }): FlowNode {
  const raw = { ...node.data.raw };
  patchRaw(raw, patch);
  return { ...node, data: { ...node.data, raw } };
}

export function toFlow(doc: CanvasDoc): { nodes: FlowNode[]; edges: FlowEdge[] } {
  return {
    nodes: doc.nodes.map((raw) => ({
      id: raw.id,
      type: raw.type === 'text' ? 'text' : isNoteFile(raw) ? 'note' : 'other',
      position: { x: raw.x, y: raw.y },
      width: raw.width,
      height: raw.height,
      data: { raw },
    })),
    edges: doc.edges.map((raw) => ({
      id: raw.id,
      source: raw.fromNode,
      target: raw.toNode,
      sourceHandle: typeof raw.fromSide === 'string' ? raw.fromSide : 'right',
      targetHandle: typeof raw.toSide === 'string' ? raw.toSide : 'left',
      data: { raw },
    })),
  };
}

export function fromFlow(doc: CanvasDoc, nodes: FlowNode[], edges: FlowEdge[]): string {
  const ids = new Set(nodes.map((n) => n.id));
  const out: CanvasDoc = {
    ...doc,
    nodes: nodes.map((n) => ({
      ...n.data.raw,
      x: Math.round(n.position.x),
      y: Math.round(n.position.y),
      width: Math.round(n.width ?? n.data.raw.width),
      height: Math.round(n.height ?? n.data.raw.height),
    })),
    // Aresta sem uma das pontas não é válida no JSON Canvas.
    edges: edges
      .filter((e) => ids.has(e.source) && ids.has(e.target))
      .map((e) => ({
        ...e.data?.raw,
        id: e.id,
        fromNode: e.source,
        toNode: e.target,
      })),
  };
  return JSON.stringify(out, null, '\t');
}
