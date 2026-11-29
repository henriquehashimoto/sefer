import {
  Background,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Type } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, fetchCanvas, saveCanvas } from '../api.ts';
import { ConflictModal, type ConflictState } from '../components/ConflictModal.tsx';
import { OtherCard, TextCard } from './cards.tsx';
import {
  type CanvasDoc,
  type FlowEdge,
  type FlowNode,
  fromFlow,
  newTextNode,
  parseCanvas,
  toFlow,
} from './jsonCanvas.ts';

const NODE_TYPES = { text: TextCard, other: OtherCard };
const SAVE_DELAY_MS = 600;

function Board({ path, initial }: { path: string; initial: { doc: CanvasDoc; hash: string } }) {
  const start = toFlow(initial.doc);
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(start.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<FlowEdge>(start.edges);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [saveError, setSaveError] = useState(false);
  const { screenToFlowPosition } = useReactFlow();
  const wrapRef = useRef<HTMLDivElement>(null);

  const docRef = useRef(initial.doc);
  const baseHashRef = useRef(initial.hash);
  // Último conteúdo gravado (ou carregado): evita salvar por seleção/zoom.
  const savedRef = useRef(fromFlow(initial.doc, start.nodes, start.edges));
  const conflictRef = useRef(false);
  const pendingRef = useRef<string | null>(null);

  const save = useCallback(
    async (content: string) => {
      if (conflictRef.current) return;
      pendingRef.current = null;
      try {
        const res = await saveCanvas(path, content, baseHashRef.current);
        baseHashRef.current = res.hash;
        savedRef.current = content;
        setSaveError(false);
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          conflictRef.current = true;
          setConflict({
            path,
            localContent: content,
            diskContent: String(err.body.currentContent ?? ''),
            diskHash: String(err.body.currentHash ?? ''),
          });
        } else {
          setSaveError(true);
        }
      }
    },
    [path],
  );

  useEffect(() => {
    const content = fromFlow(docRef.current, nodes, edges);
    if (content === savedRef.current) return;
    pendingRef.current = content;
    const timer = setTimeout(() => void save(content), SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [nodes, edges, save]);

  // Ao sair do canvas, grava na hora o que ainda estava no debounce.
  useEffect(
    () => () => {
      if (pendingRef.current) void save(pendingRef.current);
    },
    [save],
  );

  function addTextCard() {
    const rect = wrapRef.current?.getBoundingClientRect();
    const center = rect
      ? screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
      : { x: 0, y: 0 };
    const card = newTextNode({ x: center.x - 120, y: center.y - 50 });
    setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), { ...card, selected: true }]);
  }

  function loadDisk(doc: CanvasDoc, hash: string) {
    const flow = toFlow(doc);
    docRef.current = doc;
    baseHashRef.current = hash;
    savedRef.current = fromFlow(doc, flow.nodes, flow.edges);
    pendingRef.current = null;
    setNodes(flow.nodes);
    setEdges(flow.edges);
    conflictRef.current = false;
    setConflict(null);
  }

  return (
    <div ref={wrapRef} className="relative min-h-0 flex-1" data-testid="canvas-board">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        deleteKeyCode={['Backspace', 'Delete']}
        fitView
        proOptions={{ hideAttribution: true }}
      >
        <Background />
        <Controls showInteractive={false} />
      </ReactFlow>
      <div className="absolute top-3 left-3 z-10 flex items-center gap-2">
        <button
          type="button"
          onClick={addTextCard}
          className="flex items-center gap-1.5 rounded-md border border-line bg-bg-alt px-2.5 py-1.5 text-xs text-fg hover:bg-hover"
        >
          <Type size={14} />
          Novo card de texto
        </button>
        {saveError && <span className="text-xs text-danger">Erro ao salvar o canvas.</span>}
      </div>
      {conflict && (
        <ConflictModal
          conflict={conflict}
          onKeepLocal={() => {
            baseHashRef.current = conflict.diskHash;
            conflictRef.current = false;
            setConflict(null);
            void save(conflict.localContent);
          }}
          onUseDisk={() => loadDisk(parseCanvas(conflict.diskContent), conflict.diskHash)}
        />
      )}
    </div>
  );
}

export function CanvasView({ path }: { path: string }) {
  const [loaded, setLoaded] = useState<{ doc: CanvasDoc; hash: string } | 'error' | null>(null);

  useEffect(() => {
    setLoaded(null);
    fetchCanvas(path)
      .then((file) => setLoaded({ doc: parseCanvas(file.content), hash: file.hash }))
      .catch(() => setLoaded('error'));
  }, [path]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-11 shrink-0 items-center border-b border-line bg-bg px-3 text-sm font-medium">
        {path.replace(/\.canvas$/i, '')}
      </header>
      {loaded === 'error' ? (
        <p className="p-4 text-sm text-muted">Não foi possível abrir o canvas.</p>
      ) : (
        loaded && (
          <ReactFlowProvider>
            <Board path={path} initial={loaded} />
          </ReactFlowProvider>
        )
      )}
    </div>
  );
}
