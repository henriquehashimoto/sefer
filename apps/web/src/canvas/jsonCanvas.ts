import type { Edge, Node } from '@xyflow/react';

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

export type FlowNode = Node<{ raw: CanvasNodeRaw }, 'text' | 'other'>;
export type FlowEdge = Edge<{ raw: CanvasEdgeRaw }>;

export function parseCanvas(content: string): CanvasDoc {
  const doc = JSON.parse(content) as Partial<CanvasDoc>;
  return { ...doc, nodes: doc.nodes ?? [], edges: doc.edges ?? [] };
}

const newId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 16);

export function newTextNode(at: { x: number; y: number }): FlowNode {
  const raw: CanvasNodeRaw = {
    id: newId(),
    type: 'text',
    text: '',
    x: at.x,
    y: at.y,
    width: 240,
    height: 100,
  };
  return {
    id: raw.id,
    type: 'text',
    position: at,
    width: raw.width,
    height: raw.height,
    data: { raw },
  };
}

export function toFlow(doc: CanvasDoc): { nodes: FlowNode[]; edges: FlowEdge[] } {
  return {
    nodes: doc.nodes.map((raw) => ({
      id: raw.id,
      type: raw.type === 'text' ? 'text' : 'other',
      position: { x: raw.x, y: raw.y },
      width: raw.width,
      height: raw.height,
      data: { raw },
    })),
    edges: doc.edges.map((raw) => ({
      id: raw.id,
      source: raw.fromNode,
      target: raw.toNode,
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
      .map((e) => ({ ...e.data?.raw, id: e.id, fromNode: e.source, toNode: e.target })),
  };
  return JSON.stringify(out, null, '\t');
}
