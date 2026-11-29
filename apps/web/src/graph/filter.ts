import type { GraphData, GraphNode } from '../api.ts';

export type GraphFilters = {
  query: string;
  folder: string;
  tag: string;
  showOrphans: boolean;
  showUnresolved: boolean;
  showEventNotes: boolean;
};

export type ColorGroup = {
  id: string;
  query: string;
  color: string;
};

export const DEFAULT_GRAPH_FILTERS: GraphFilters = {
  query: '',
  folder: '',
  tag: '',
  showOrphans: true,
  showUnresolved: true,
  showEventNotes: true,
};

export const GROUP_COLOR_PRESETS = [
  '#b45309',
  '#0f766e',
  '#1d4ed8',
  '#9333ea',
  '#be123c',
  '#4d7c0f',
] as const;

const COLLATOR = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

function hasTag(node: GraphNode, targetTag: string): boolean {
  const needle = normalize(targetTag.trim().replace(/^#+/, ''));
  if (!needle) return false;
  return node.tags.some((t) => {
    const nt = normalize(t);
    return nt === needle || nt.startsWith(`${needle}/`);
  });
}

function inFolder(node: GraphNode, folderPrefix: string): boolean {
  const needle = normalize(folderPrefix.trim().replace(/^\/+|\/+$/g, ''));
  if (!needle) return true;
  const nodeFolder = normalize(node.folder);
  return nodeFolder === needle || nodeFolder.startsWith(`${needle}/`);
}

function matchesTitleOrPath(node: GraphNode, normalizedNeedle: string): boolean {
  return (
    normalize(node.label).includes(normalizedNeedle) ||
    normalize(node.path ?? '').includes(normalizedNeedle)
  );
}

export function matchesGroupRule(node: GraphNode, rawQuery: string): boolean {
  const trimmed = rawQuery.trim();
  if (!trimmed) return false;

  if (trimmed.toLowerCase().startsWith('type:')) {
    const kind = normalize(trimmed.slice(5).trim());
    return kind === 'event' && node.eventId !== null;
  }
  if (trimmed.toLowerCase().startsWith('tag:')) {
    return hasTag(node, trimmed.slice(4));
  }
  if (trimmed.startsWith('#')) {
    return hasTag(node, trimmed.slice(1));
  }
  if (trimmed.toLowerCase().startsWith('path:')) {
    const prefix = normalize(trimmed.slice(5).trim().replace(/^\/+/, ''));
    if (!prefix) return false;
    const nodePath = normalize(node.path ?? '');
    return nodePath.startsWith(prefix) || inFolder(node, prefix);
  }

  return matchesTitleOrPath(node, normalize(trimmed));
}

export function filterGraph(data: GraphData, filters: GraphFilters): GraphData {
  const q = normalize(filters.query.trim());

  const candidateNodes = data.nodes.filter((node) => {
    if (!filters.showUnresolved && !node.exists) return false;
    if (!filters.showEventNotes && node.eventId !== null) return false;
    if (filters.folder && !inFolder(node, filters.folder)) return false;
    if (filters.tag && !hasTag(node, filters.tag)) return false;
    if (q) {
      const match = matchesTitleOrPath(node, q) || node.tags.some((t) => normalize(t).includes(q));
      if (!match) return false;
    }
    return true;
  });

  const candidateIds = new Set(candidateNodes.map((n) => n.id));
  const survivingEdges = data.edges.filter(
    (e) => candidateIds.has(e.source) && candidateIds.has(e.target),
  );

  if (filters.showOrphans) {
    return { nodes: candidateNodes, edges: survivingEdges };
  }

  const connectedIds = new Set<string>();
  for (const edge of survivingEdges) {
    connectedIds.add(edge.source);
    connectedIds.add(edge.target);
  }

  return {
    nodes: candidateNodes.filter((n) => connectedIds.has(n.id)),
    edges: survivingEdges,
  };
}

export function resolveNodeColor(
  node: GraphNode,
  groups: readonly ColorGroup[],
  defaults: { nodeDefault: string; nodeUnresolved: string; nodeEvent: string },
): string {
  for (const group of groups) {
    if (matchesGroupRule(node, group.query)) {
      return group.color;
    }
  }
  if (node.eventId !== null) return defaults.nodeEvent;
  return node.exists ? defaults.nodeDefault : defaults.nodeUnresolved;
}

export function extractFolders(nodes: readonly GraphNode[]): string[] {
  const folders = new Set<string>();
  for (const node of nodes) {
    if (node.folder) folders.add(node.folder);
  }
  return [...folders].sort((a, b) => COLLATOR.compare(a, b));
}

export function extractGraphTags(nodes: readonly GraphNode[]): string[] {
  const tags = new Map<string, string>();
  for (const node of nodes) {
    for (const tag of node.tags) {
      const key = tag.toLowerCase();
      if (!tags.has(key)) tags.set(key, tag);
    }
  }
  return [...tags.values()].sort((a, b) => COLLATOR.compare(a, b));
}

export function openGraphNode(
  node: GraphNode,
  onSelectNote: (path: string) => void,
  onCreateNote: (name: string) => void,
): void {
  if (node.exists && node.path) {
    onSelectNote(node.path);
  } else {
    onCreateNote(node.label);
  }
}
