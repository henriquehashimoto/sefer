import Graph from 'graphology';
import forceAtlas2 from 'graphology-layout-forceatlas2';
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import Sigma from 'sigma';
import type { GraphData, GraphNode } from '../api.ts';
import { THEME_CHANGE_EVENT } from '../theme/manager.ts';

export type GraphPalette = {
  nodeDefault: string;
  nodeUnresolved: string;
  nodeAccent: string;
  nodeDim: string;
  edgeDefault: string;
  edgeHighlight: string;
  labelColor: string;
  labelBg: string;
};

type GraphCanvasProps = {
  data: GraphData;
  focusedNodeId?: string | null;
  getNodeColor?: (node: GraphNode, palette: GraphPalette) => string;
  onSelectNode: (node: GraphNode) => void;
  showControls?: boolean;
  compact?: boolean;
  testId?: string;
};

function readPalette(): GraphPalette {
  const style = getComputedStyle(document.documentElement);
  const pick = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    nodeDefault: pick('--graph-node', pick('--text-muted', '#7a7368')),
    nodeUnresolved: pick('--graph-node-unresolved', pick('--text-faint', '#a1998c')),
    nodeAccent: pick('--graph-node-focused', pick('--interactive-accent', '#8c5a2b')),
    nodeDim: pick('--background-modifier-border', '#e2dccf'),
    edgeDefault: pick('--graph-line', pick('--background-modifier-border', '#e2dccf')),
    edgeHighlight: pick('--graph-node-focused', pick('--interactive-accent', '#8c5a2b')),
    labelColor: pick('--graph-text', pick('--text-normal', '#2a2723')),
    labelBg: pick('--background-secondary', '#f3efe6'),
  };
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function nodeRadius(degree: number, isFocused: boolean, compact: boolean): number {
  const base = compact ? 5 : 4.5;
  const scaled = Math.min(compact ? 11 : 14, base + Math.sqrt(degree) * 2.4);
  return isFocused ? Math.max(scaled + 2.5, compact ? 9 : 10) : scaled;
}

export function GraphCanvas({
  data,
  focusedNodeId = null,
  getNodeColor,
  onSelectNode,
  showControls = true,
  compact = false,
  testId = 'graph-canvas',
}: GraphCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sigmaRef = useRef<Sigma | null>(null);
  const onSelectRef = useRef(onSelectNode);
  onSelectRef.current = onSelectNode;
  const getNodeColorRef = useRef(getNodeColor);
  getNodeColorRef.current = getNodeColor;

  const [webglError, setWebglError] = useState(false);
  const [themeTick, setThemeTick] = useState(0);

  useEffect(() => {
    const onChange = () => setThemeTick((t) => t + 1);
    window.addEventListener(THEME_CHANGE_EVENT, onChange);
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    mq?.addEventListener('change', onChange);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, onChange);
      mq?.removeEventListener('change', onChange);
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: themeTick recria o canvas ao alternar tema claro/escuro
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    setWebglError(false);

    if (data.nodes.length === 0) {
      sigmaRef.current?.kill();
      sigmaRef.current = null;
      return;
    }

    const palette = readPalette();
    const graph = new Graph({ multi: false, type: 'undirected' });
    const nodeMeta = new Map<string, GraphNode>();

    const count = data.nodes.length;
    data.nodes.forEach((node, idx) => {
      nodeMeta.set(node.id, node);
      const isFocused = node.id === focusedNodeId;
      const angle = (2 * Math.PI * idx) / Math.max(1, count);
      const folderOffset = (hashString(node.folder || 'root') % 17) * 0.15;
      const radius = isFocused ? 0 : 8 + (idx % 5) * 2.5 + folderOffset;

      graph.addNode(node.id, {
        label: node.label,
        x: isFocused ? 0 : Math.cos(angle) * radius,
        y: isFocused ? 0 : Math.sin(angle) * radius,
        size: nodeRadius(node.degree, isFocused, compact),
        color: isFocused
          ? palette.nodeAccent
          : node.exists
            ? palette.nodeDefault
            : palette.nodeUnresolved,
      });
    });

    for (const edge of data.edges) {
      if (
        edge.source !== edge.target &&
        graph.hasNode(edge.source) &&
        graph.hasNode(edge.target) &&
        !graph.hasEdge(edge.source, edge.target)
      ) {
        graph.addEdge(edge.source, edge.target, {
          color: palette.edgeDefault,
          size: compact ? 1 : 1.15,
        });
      }
    }

    if (count > 1) {
      forceAtlas2.assign(graph, {
        iterations: compact ? 90 : 120,
        settings: {
          gravity: compact ? 2.5 : 1.4,
          scalingRatio: compact ? 3 : 5,
          barnesHutOptimize: count > 150,
          slowDown: 2,
        },
      });
    }

    let hoveredNode: string | null = null;
    let hoveredNeighbors = new Set<string>();
    let draggedRecently = false;

    let sigma: Sigma;
    try {
      sigma = new Sigma(graph, container, {
        settings: {
          renderLabels: true,
          enableNodeDrag: true,
          labelRenderedSizeThreshold: compact ? 2 : 5,
          minCameraRatio: 0.15,
          maxCameraRatio: 8,
          allowInvalidContainer: true,
        },
        nodeReducer: (key, display) => {
          const meta = nodeMeta.get(key);
          const resolvedColor =
            key === focusedNodeId
              ? palette.nodeAccent
              : meta && getNodeColorRef.current
                ? getNodeColorRef.current(meta, palette)
                : display.color;
          const next = {
            ...display,
            color: resolvedColor,
            labelColor: palette.labelColor,
            labelSize: compact ? 11 : 12,
            backdropColor: palette.labelBg,
          };
          if (key === focusedNodeId) {
            next.labelVisibility = 'visible';
            next.zIndex = 2;
          }
          if (hoveredNode) {
            if (key === hoveredNode || hoveredNeighbors.has(key)) {
              next.highlighted = key === hoveredNode;
              next.labelVisibility = 'visible';
              next.zIndex = 3;
            } else {
              next.color = palette.nodeDim;
              next.labelVisibility = 'hidden';
              next.opacity = 0.35;
              next.zIndex = 0;
            }
          } else if (meta && !meta.exists) {
            next.opacity = 0.65;
          }
          return next;
        },
        edgeReducer: (key, display) => {
          if (!hoveredNode) return display;
          const [src, tgt] = graph.extremities(key);
          if (src === hoveredNode || tgt === hoveredNode) {
            return {
              ...display,
              color: palette.edgeHighlight,
              size: 2,
              zIndex: 2,
            };
          }
          return {
            ...display,
            visibility: 'hidden',
          };
        },
      });
    } catch {
      setWebglError(true);
      return;
    }

    sigmaRef.current = sigma;

    sigma.on('enterNode', ({ node }) => {
      hoveredNode = node;
      hoveredNeighbors = new Set(graph.neighbors(node));
      container.style.cursor = 'pointer';
      sigma.refresh({ skipIndexation: true });
    });

    sigma.on('leaveNode', () => {
      hoveredNode = null;
      hoveredNeighbors = new Set();
      container.style.cursor = 'grab';
      sigma.refresh({ skipIndexation: true });
    });

    sigma.on('nodeDragStart', () => {
      draggedRecently = true;
      container.style.cursor = 'grabbing';
    });

    sigma.on('nodeDragEnd', () => {
      container.style.cursor = hoveredNode ? 'pointer' : 'grab';
      setTimeout(() => {
        draggedRecently = false;
      }, 60);
    });

    sigma.on('clickNode', ({ node }) => {
      if (draggedRecently) return;
      const meta = nodeMeta.get(node);
      if (meta) onSelectRef.current(meta);
    });

    return () => {
      sigma.kill();
      if (sigmaRef.current === sigma) sigmaRef.current = null;
    };
  }, [data, focusedNodeId, compact, themeTick]);

  // Recolore os nós ao editar grupos sem destruir o layout nem a câmera
  // biome-ignore lint/correctness/useExhaustiveDependencies: getNodeColor é lido via ref no nodeReducer
  useEffect(() => {
    sigmaRef.current?.refresh({ skipIndexation: true });
  }, [getNodeColor]);

  function zoomIn() {
    void sigmaRef.current?.getCamera().zoomIn({ duration: 200 });
  }

  function zoomOut() {
    void sigmaRef.current?.getCamera().zoomOut({ duration: 200 });
  }

  function resetView() {
    void sigmaRef.current?.getCamera().reset({ duration: 250 });
  }

  if (webglError) {
    return (
      <div
        data-testid={testId}
        className="grid h-full w-full place-items-center p-4 text-center text-xs text-muted"
      >
        <p>Não foi possível inicializar o gráfico WebGL neste navegador.</p>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div ref={containerRef} data-testid={testId} className="h-full w-full cursor-grab bg-bg" />
      {showControls && data.nodes.length > 0 && (
        <div className="absolute right-4 bottom-4 z-10 flex flex-col gap-1 rounded-lg border border-line bg-bg-alt/95 p-1 shadow-md backdrop-blur-xs">
          <button
            type="button"
            title="Aproximar"
            aria-label="Aproximar grafo"
            onClick={zoomIn}
            className="rounded p-1.5 text-muted hover:bg-hover hover:text-fg"
          >
            <ZoomIn size={16} />
          </button>
          <button
            type="button"
            title="Afastar"
            aria-label="Afastar grafo"
            onClick={zoomOut}
            className="rounded p-1.5 text-muted hover:bg-hover hover:text-fg"
          >
            <ZoomOut size={16} />
          </button>
          <button
            type="button"
            title="Centralizar grafo"
            aria-label="Centralizar grafo"
            onClick={resetView}
            className="rounded p-1.5 text-muted hover:bg-hover hover:text-fg"
          >
            <Maximize2 size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
