import { Background, Controls, ReactFlow } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useEffect, useState } from 'react';
import { fetchCanvas } from '../api.ts';

export function CanvasView({ path }: { path: string }) {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    setState('loading');
    fetchCanvas(path)
      .then(() => setState('ready'))
      .catch(() => setState('error'));
  }, [path]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-11 shrink-0 items-center border-b border-line bg-bg px-3 text-sm font-medium">
        {path.replace(/\.canvas$/i, '')}
      </header>
      <div className="min-h-0 flex-1" data-testid="canvas-board">
        {state === 'error' ? (
          <p className="p-4 text-sm text-muted">Não foi possível abrir o canvas.</p>
        ) : (
          state === 'ready' && (
            <ReactFlow nodes={[]} edges={[]} fitView proOptions={{ hideAttribution: true }}>
              <Background />
              <Controls showInteractive={false} />
            </ReactFlow>
          )
        )}
      </div>
    </div>
  );
}
