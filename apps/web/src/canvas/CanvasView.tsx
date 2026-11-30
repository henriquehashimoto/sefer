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
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, fetchCanvas, type NoteSummary, saveCanvas } from '../api.ts';
import { ConflictModal, type ConflictState } from '../components/ConflictModal.tsx';
import { QuickSwitcher } from '../components/QuickSwitcher.tsx';
import { type SaveStatus, STATUS_LABEL } from '../saveStatus.ts';
import { ColorPicker } from './ColorPicker.tsx';
import { NoteCard, OpenNoteContext, OtherCard, TextCard } from './cards.tsx';
import {
  type CanvasDoc,
  colorOf,
  type FlowEdge,
  type FlowNode,
  fromFlow,
  newEdge,
  newNoteNode,
  newTextNode,
  parseCanvas,
  setEdgeRaw,
  setNodeRaw,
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
  const color = colorOf(raw?.color);
  return {
    ...e,
    label: typeof raw?.label === 'string' ? raw.label : undefined,
    markerEnd: { type: MarkerType.ArrowClosed, color },
    style: color ? { stroke: color, strokeWidth: 2 } : undefined,
  };
}

type Loaded = { doc: CanvasDoc; hash: string };
type Point = { x: number; y: number };

function Header({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex h-11 shrink-0 items-center gap-3 border-b border-line bg-bg px-3 text-sm font-medium">
      {title}
      {children}
    </header>
  );
}

function Board({
  path,
  title,
  initial,
  notes,
}: {
  path: string;
  title: string;
  initial: Loaded;
  notes: NoteSummary[];
}) {
  const start = toFlow(initial.doc);
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(start.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<FlowEdge>(start.edges);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [status, setStatus] = useState<SaveStatus>('saved');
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
      setStatus('saving');
      try {
        const res = await saveCanvas(path, content, baseHashRef.current);
        baseHashRef.current = res.hash;
        savedRef.current = content;
        // Se editou durante o PUT, ainda há o que gravar.
        setStatus(pendingRef.current ? 'dirty' : 'saved');
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          conflictRef.current = true;
          setStatus('conflict');
          setConflict({
            path,
            localContent: content,
            diskContent: String(err.body.currentContent ?? ''),
            diskHash: String(err.body.currentHash ?? ''),
          });
        } else {
          setStatus('error');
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
    if (content === savedRef.current) {
      // Voltou ao que está gravado (ex.: desfez antes do debounce).
      pendingRef.current = null;
      setStatus((s) => (s === 'dirty' ? 'saved' : s));
      return;
    }
    pendingRef.current = content;
    setStatus((s) => (s === 'conflict' || s === 'saving' ? s : 'dirty'));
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

  // Sair da página com algo não gravado pede confirmação.
  useEffect(() => {
    if (status === 'saved') return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [status]);

  const displayEdges = useMemo(() => edges.map(withDisplay), [edges]);
  const selectedNodes = nodes.filter((n) => n.selected);
  const selectedEdge =
    edges.filter((e) => e.selected).length === 1 ? edges.find((e) => e.selected) : undefined;

  const onConnect = useCallback(
    (c: Connection) => setEdges((es) => addEdge(newEdge(c), es)),
    [setEdges],
  );

  function patchSelectedEdge(patch: { label?: string; color?: string }) {
    setEdges((es) => es.map((e) => (e.selected ? setEdgeRaw(e, patch) : e)));
  }

  // Sem `point` (posição na tela), o card vai para o centro da área visível.
  function addCard(make: (at: { x: number; y: number }) => FlowNode, point?: Point) {
    const rect = wrapRef.current?.getBoundingClientRect();
    const target =
      point ?? (rect && { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
    const center = target ? screenToFlowPosition(target) : { x: 0, y: 0 };
    const card = make({ x: center.x - 120, y: center.y - 50 });
    setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), { ...card, selected: true }]);
  }

  const addTextCard = (point?: Point) =>
    addCard((at) => {
      const card = newTextNode(at);
      return { ...card, data: { ...card.data, editing: true } };
    }, point);

  function clearSelection() {
    setNodes((ns) => ns.map((n) => (n.selected ? { ...n, selected: false } : n)));
    setEdges((es) => es.map((e) => (e.selected ? { ...e, selected: false } : e)));
  }

  useCanvasShortcuts({
    t: () => addTextCard(),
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
    setStatus('saved');
  }

  return (
    <>
      <Header title={title}>
        <span
          data-testid="save-status"
          aria-live="polite"
          className={`ml-auto text-xs ${
            status === 'conflict' || status === 'error' ? 'font-medium text-danger' : 'text-muted'
          }`}
        >
          {STATUS_LABEL[status]}
        </span>
        {status === 'error' && (
          <button
            type="button"
            onClick={() => void save(fromFlow(docRef.current, nodes, edges))}
            className="rounded-md border border-line px-2 py-0.5 text-xs hover:bg-hover"
          >
            Tentar de novo
          </button>
        )}
      </Header>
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
          // Duplo clique no fundo cria um card (em vez de dar zoom).
          zoomOnDoubleClick={false}
          onDoubleClick={(e) => {
            if ((e.target as HTMLElement).classList.contains('react-flow__pane'))
              addTextCard({ x: e.clientX, y: e.clientY });
          }}
          connectionMode={ConnectionMode.Loose}
          deleteKeyCode={['Backspace', 'Delete']}
          // Canvas vazio não enquadra: senão o primeiro card criado move a vista debaixo do ponteiro.
          fitView={initial.doc.nodes.length > 0}
          proOptions={{ hideAttribution: true }}
        >
          <Background />
          <Controls showInteractive={false} />
        </ReactFlow>
        <div className="absolute top-3 left-3 z-10 flex items-center gap-2">
          <button
            type="button"
            onClick={() => addTextCard()}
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
              <ColorPicker
                value={selectedEdge.data?.raw.color}
                onChange={(color) => patchSelectedEdge({ color })}
              />
            </div>
          )}
          {!selectedEdge && selectedNodes.length > 0 && (
            <div className="flex items-center gap-2 rounded-md border border-line bg-bg-alt px-2 py-1">
              <ColorPicker
                value={
                  selectedNodes.every((n) => n.data.raw.color === selectedNodes[0]?.data.raw.color)
                    ? selectedNodes[0]?.data.raw.color
                    : undefined
                }
                onChange={(color) =>
                  setNodes((ns) => ns.map((n) => (n.selected ? setNodeRaw(n, { color }) : n)))
                }
              />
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
    </>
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
  const title = path.replace(/\.canvas$/i, '');

  useEffect(() => {
    setLoaded(null);
    fetchCanvas(path)
      .then((file) => setLoaded({ doc: parseCanvas(file.content), hash: file.hash }))
      .catch(() => setLoaded('error'));
  }, [path]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {loaded === 'error' || loaded === null ? <Header title={title} /> : null}
      {loaded === 'error' ? (
        <p className="p-4 text-sm text-muted">Não foi possível abrir o canvas.</p>
      ) : (
        loaded && (
          <OpenNoteContext.Provider value={onOpenNote}>
            <ReactFlowProvider>
              <Board path={path} title={title} initial={loaded} notes={notes} />
            </ReactFlowProvider>
          </OpenNoteContext.Provider>
        )
      )}
    </div>
  );
}
