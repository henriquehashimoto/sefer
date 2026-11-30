import {
  addEdge,
  Background,
  type Connection,
  ConnectionMode,
  Controls,
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { FileText, Keyboard, Type } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, fetchCanvas, type NoteSummary, saveCanvas } from '../api.ts';
import { ConflictModal, type ConflictState } from '../components/ConflictModal.tsx';
import { QuickSwitcher } from '../components/QuickSwitcher.tsx';
import { NoteCard, OpenNoteContext, OtherCard, TextCard } from './cards.tsx';
import {
  CANVAS_COLORS,
  type CanvasDoc,
  type FlowEdge,
  type FlowNode,
  fromFlow,
  newEdge,
  newNoteNode,
  newTextNode,
  parseCanvas,
  setEdgeRaw,
  toFlow,
} from './jsonCanvas.ts';
import { useCanvasShortcuts } from './shortcuts.ts';

const NODE_TYPES = { text: TextCard, note: NoteCard, other: OtherCard };
const SAVE_DELAY_MS = 600;
const SHORTCUTS: [string, string][] = [
  ['T', 'Novo card de texto'],
  ['N', 'Adicionar nota'],
  ['Esc', 'Limpar a seleção'],
  ['?', 'Mostrar ou esconder esta lista'],
];

// Aparência derivada de `data.raw` (rótulo, cor): a fonte da verdade continua sendo o JSON Canvas.
function withDisplay(e: FlowEdge): FlowEdge {
  const raw = e.data?.raw;
  const color = CANVAS_COLORS[String(raw?.color ?? '')];
  return {
    ...e,
    label: typeof raw?.label === 'string' ? raw.label : undefined,
    markerEnd: { type: MarkerType.ArrowClosed, color },
    style: color ? { stroke: color, strokeWidth: 2 } : undefined,
  };
}

type Loaded = { doc: CanvasDoc; hash: string };

function Board({ path, initial, notes }: { path: string; initial: Loaded; notes: NoteSummary[] }) {
  const start = toFlow(initial.doc);
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(start.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<FlowEdge>(start.edges);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [saveError, setSaveError] = useState(false);
  const [picking, setPicking] = useState(false);
  const [help, setHelp] = useState(false);
  const { screenToFlowPosition } = useReactFlow();
  const wrapRef = useRef<HTMLDivElement>(null);

  const docRef = useRef(initial.doc);
  const baseHashRef = useRef(initial.hash);
  // Último conteúdo gravado (ou carregado): evita salvar por seleção/zoom.
  const savedRef = useRef(fromFlow(initial.doc, start.nodes, start.edges));
  const conflictRef = useRef(false);
  const pendingRef = useRef<string | null>(null);

  const write = useCallback(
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

  // Fila: um PUT por vez, cada um com o hash devolvido pelo anterior (senão vira falso conflito).
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const save = useCallback(
    (content: string) => {
      queueRef.current = queueRef.current.then(() => write(content));
      return queueRef.current;
    },
    [write],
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

  const displayEdges = useMemo(() => edges.map(withDisplay), [edges]);
  const selectedEdge =
    edges.filter((e) => e.selected).length === 1 ? edges.find((e) => e.selected) : undefined;

  const onConnect = useCallback(
    (c: Connection) => setEdges((es) => addEdge(newEdge(c), es)),
    [setEdges],
  );

  function patchSelectedEdge(patch: { label?: string; color?: string }) {
    setEdges((es) => es.map((e) => (e.selected ? setEdgeRaw(e, patch) : e)));
  }

  function addCard(make: (at: { x: number; y: number }) => FlowNode) {
    const rect = wrapRef.current?.getBoundingClientRect();
    const center = rect
      ? screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
      : { x: 0, y: 0 };
    const card = make({ x: center.x - 120, y: center.y - 50 });
    setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), { ...card, selected: true }]);
  }

  function clearSelection() {
    setNodes((ns) => ns.map((n) => (n.selected ? { ...n, selected: false } : n)));
    setEdges((es) => es.map((e) => (e.selected ? { ...e, selected: false } : e)));
  }

  useCanvasShortcuts({
    t: () => addCard(newTextNode),
    n: () => setPicking(true),
    '?': () => setHelp((v) => !v),
    escape: () => (help ? setHelp(false) : clearSelection()),
  });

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
        edges={displayEdges}
        nodeTypes={NODE_TYPES}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        // O pan do React Flow cancela o mousedown, então clicar no fundo não tira o foco sozinho.
        onPaneClick={() => (document.activeElement as HTMLElement | null)?.blur()}
        connectionMode={ConnectionMode.Loose}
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
          onClick={() => addCard(newTextNode)}
          title="Novo card de texto (T)"
          className="flex items-center gap-1.5 rounded-md border border-line bg-bg-alt px-2.5 py-1.5 text-xs text-fg hover:bg-hover"
        >
          <Type size={14} />
          Novo card de texto
        </button>
        <button
          type="button"
          onClick={() => setPicking(true)}
          title="Adicionar nota (N)"
          className="flex items-center gap-1.5 rounded-md border border-line bg-bg-alt px-2.5 py-1.5 text-xs text-fg hover:bg-hover"
        >
          <FileText size={14} />
          Adicionar nota
        </button>
        {selectedEdge && (
          <div className="flex items-center gap-2 rounded-md border border-line bg-bg-alt px-2 py-1">
            <input
              aria-label="Rótulo da seta"
              placeholder="Rótulo"
              value={String(selectedEdge.data?.raw.label ?? '')}
              onChange={(e) => patchSelectedEdge({ label: e.target.value })}
              className="w-32 bg-transparent text-xs text-fg outline-none"
            />
            {Object.entries(CANVAS_COLORS).map(([key, hex]) => (
              <button
                key={key}
                type="button"
                aria-label={`Cor ${key}`}
                aria-pressed={selectedEdge.data?.raw.color === key}
                onClick={() => patchSelectedEdge({ color: key })}
                style={{ background: hex }}
                className="h-4 w-4 rounded-full border border-line aria-pressed:ring-2 aria-pressed:ring-accent"
              />
            ))}
            <button
              type="button"
              onClick={() => patchSelectedEdge({ color: undefined })}
              className="text-xs text-muted hover:text-fg"
            >
              Sem cor
            </button>
          </div>
        )}
        <button
          type="button"
          aria-label="Atalhos de teclado"
          aria-expanded={help}
          title="Atalhos (?)"
          onClick={() => setHelp((v) => !v)}
          className="rounded-md border border-line bg-bg-alt p-1.5 text-fg hover:bg-hover"
        >
          <Keyboard size={14} />
        </button>
        {saveError && <span className="text-xs text-danger">Erro ao salvar o canvas.</span>}
      </div>
      {help && (
        <section
          aria-label="Atalhos do canvas"
          className="absolute top-14 left-3 z-10 rounded-md border border-line bg-bg-alt p-3 text-xs text-fg shadow-lg"
        >
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            {SHORTCUTS.map(([key, label]) => (
              <div key={key} className="contents">
                <dt>
                  <kbd className="rounded border border-line px-1.5 py-0.5">{key}</kbd>
                </dt>
                <dd>{label}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <QuickSwitcher
        open={picking}
        notes={notes}
        onClose={() => setPicking(false)}
        onSelect={(file) => addCard((at) => newNoteNode(file, at))}
      />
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

export function CanvasView({
  path,
  notes,
  onOpenNote,
}: {
  path: string;
  notes: NoteSummary[];
  onOpenNote: (path: string) => void;
}) {
  const [loaded, setLoaded] = useState<Loaded | 'error' | null>(null);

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
          <OpenNoteContext.Provider value={onOpenNote}>
            <ReactFlowProvider>
              <Board path={path} initial={loaded} notes={notes} />
            </ReactFlowProvider>
          </OpenNoteContext.Provider>
        )
      )}
    </div>
  );
}
