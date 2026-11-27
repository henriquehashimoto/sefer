import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { fetchGraph, type GraphData, type GraphNode } from '../api.ts';
import { GraphCanvas } from './GraphCanvas.tsx';

type GlobalGraphViewProps = {
  onSelectNote: (path: string) => void;
  onCreateNote: (name: string) => void;
};

export function GlobalGraphView({ onSelectNote, onCreateNote }: GlobalGraphViewProps) {
  const [data, setData] = useState<GraphData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const graph = await fetchGraph();
      setData(graph);
    } catch {
      setError('Não foi possível carregar o grafo.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSelectNode = useCallback(
    (node: GraphNode) => {
      if (node.exists && node.path) {
        onSelectNote(node.path);
      } else {
        onCreateNote(node.label);
      }
    },
    [onCreateNote, onSelectNote],
  );

  if (error) {
    return (
      <div className="grid flex-1 place-items-center p-8 text-center">
        <div className="space-y-3">
          <p className="text-sm text-danger">{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-md border border-line bg-bg-alt px-3 py-1.5 text-xs text-fg hover:bg-hover"
          >
            <RefreshCw size={14} />
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="grid flex-1 place-items-center text-sm text-muted">Carregando grafo…</div>
    );
  }

  if (data.nodes.length === 0) {
    return (
      <div className="grid flex-1 place-items-center p-8 text-center">
        <div className="space-y-2">
          <h1 className="font-reading text-2xl text-fg">Grafo vazio</h1>
          <p className="text-sm text-muted">
            Crie algumas notas com [[wikilinks]] para vê-las aqui.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex-1 overflow-hidden">
      <GraphCanvas data={data} onSelectNode={handleSelectNode} testId="global-graph-canvas" />
    </div>
  );
}
