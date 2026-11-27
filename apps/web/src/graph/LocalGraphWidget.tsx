import { ChevronDown, ChevronRight, Waypoints } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { fetchGraph, type GraphData, type GraphNode } from '../api.ts';
import { openGraphNode } from './filter.ts';
import { GraphCanvas } from './GraphCanvas.tsx';

type LocalGraphWidgetProps = {
  activePath: string | null;
  revision: number;
  onSelectNote: (path: string) => void;
  onCreateNote: (name: string) => void;
};

const DEPTHS = [1, 2, 3] as const;

export function LocalGraphWidget({
  activePath,
  revision,
  onSelectNote,
  onCreateNote,
}: LocalGraphWidgetProps) {
  const [open, setOpen] = useState(true);
  const [depth, setDepth] = useState<1 | 2 | 3>(1);
  const [data, setData] = useState<GraphData>({ nodes: [], edges: [] });

  // biome-ignore lint/correctness/useExhaustiveDependencies: revision força recarga quando o índice de notas muda
  useEffect(() => {
    if (!activePath || !open) {
      setData({ nodes: [], edges: [] });
      return;
    }
    let cancelled = false;
    void fetchGraph({ center: activePath, depth })
      .then((graph) => {
        if (!cancelled) setData(graph);
      })
      .catch(() => {
        if (!cancelled) setData({ nodes: [], edges: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [activePath, depth, open, revision]);

  const handleSelectNode = useCallback(
    (node: GraphNode) => {
      if (node.id === activePath) return;
      openGraphNode(node, onSelectNote, onCreateNote);
    },
    [activePath, onCreateNote, onSelectNote],
  );

  return (
    <section className="border-b border-line">
      <div className="flex items-center justify-between px-3 py-2.5">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-muted uppercase hover:text-fg"
        >
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          <Waypoints size={13} />
          Grafo local
        </button>

        {open && activePath && (
          <fieldset
            aria-label="Profundidade do grafo local"
            className="flex items-center gap-0.5 rounded border border-line bg-bg p-0.5"
          >
            {DEPTHS.map((d) => (
              <button
                key={d}
                type="button"
                aria-label={`Profundidade ${d}`}
                aria-pressed={depth === d}
                onClick={() => setDepth(d)}
                className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                  depth === d ? 'bg-accent text-bg' : 'text-muted hover:text-fg'
                }`}
              >
                {d}
              </button>
            ))}
          </fieldset>
        )}
      </div>

      {open && (
        <div className="h-52 w-full border-t border-line/60 bg-bg">
          {!activePath ? (
            <div className="grid h-full place-items-center px-3 text-center text-xs text-muted">
              Abra uma nota para ver suas conexões.
            </div>
          ) : data.nodes.length <= 1 ? (
            <div
              data-testid="local-graph-empty"
              className="grid h-full place-items-center px-4 text-center text-xs text-muted"
            >
              Sem conexões neste nível de profundidade.
            </div>
          ) : (
            <GraphCanvas
              data={data}
              focusedNodeId={activePath}
              onSelectNode={handleSelectNode}
              showControls={false}
              compact
              testId="local-graph-canvas"
            />
          )}
        </div>
      )}
    </section>
  );
}
