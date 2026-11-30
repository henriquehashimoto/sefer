import {
  addEdge,
  Background,
  type Connection,
  ConnectionMode,
  Controls,
  type FinalConnectionState,
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { FileText, Keyboard, Redo2, Type, Undo2 } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, fetchCanvas, type NoteSummary, saveCanvas } from '../api.ts';
import { ConflictModal, type ConflictState } from '../components/ConflictModal.tsx';
import { QuickSwitcher } from '../components/QuickSwitcher.tsx';
import { type SaveStatus, STATUS_LABEL } from '../saveStatus.ts';
import { ColorPicker } from './ColorPicker.tsx';
import { NoteCard, OpenNoteContext, OtherCard, RecordContext, TextCard } from './cards.tsx';
import { createHistory } from './history.ts';
import {
  type CanvasDoc,
  cloneCards,
  colorOf,
  type FlowEdge,
  type FlowNode,
  fromFlow,
  newEdge,
  newLinkedTextNode,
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
  ['Ctrl+Z', 'Desfazer'],
  ['Ctrl+Shift+Z', 'Refazer'],
  ['Ctrl+D', 'Duplicar a seleção'],
  ['Ctrl+C / Ctrl+V', 'Copiar e colar cards'],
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
type Snapshot = { nodes: FlowNode[]; edges: FlowEdge[] };

// Área de transferência do canvas: vale entre canvases na mesma sessão (não usa a do sistema).
let clipboard: Snapshot | null = null;

function Header({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex h-11 shrink-0 items-center gap-3 border-b border-line bg-bg px-3 text-sm font-medium">
      {title}
      {children}
    </header>
  );
}

// `editing` é só estado de tela: restaurar um passo não deve reabrir a edição.
const snapshotOf = (nodes: FlowNode[], edges: FlowEdge[]): Snapshot => ({
  nodes: nodes.map((n) => (n.data.editing ? { ...n, data: { ...n.data, editing: false } } : n)),
  edges,
});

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

  // Desfazer/refazer: cada gesto guarda o estado de antes (`record`); restaurar grava pelo autosave.
  const nodesRef = useRef(nodes);
  const edgesRef = useRef(edges);
  nodesRef.current = nodes;
  edgesRef.current = edges;
  const [history] = useState(() => createHistory<Snapshot>());
  const [canHistory, setCanHistory] = useState({ undo: false, redo: false });
  const syncHistory = useCallback(
    () => setCanHistory({ undo: history.canUndo(), redo: history.canRedo() }),
    [history],
  );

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

  // Depender do texto (e não de nodes/edges) faz selecionar e dar zoom não rearmar o autosave
  // nem apagar um "Erro ao salvar".
  const content = useMemo(() => fromFlow(docRef.current, nodes, edges), [nodes, edges]);
  useEffect(() => {
    if (content === savedRef.current) {
      // Voltou ao que está gravado (ex.: desfez antes do debounce, ou depois de um erro).
      pendingRef.current = null;
      setStatus((s) => (s === 'dirty' || s === 'error' ? 'saved' : s));
      return;
    }
    pendingRef.current = content;
    setStatus((s) => (s === 'conflict' || s === 'saving' ? s : 'dirty'));
    const timer = setTimeout(() => void save(content), SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [content, save]);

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

  const now = () => snapshotOf(nodesRef.current, edgesRef.current);
  const record = useCallback(() => {
    history.push(snapshotOf(nodesRef.current, edgesRef.current));
    syncHistory();
  }, [history, syncHistory]);

  const sameContent = (a: Snapshot, b: Snapshot) =>
    fromFlow(docRef.current, a.nodes, a.edges) === fromFlow(docRef.current, b.nodes, b.edges);
  function restore(to: Snapshot | undefined) {
    syncHistory();
    if (!to) return;
    setNodes(to.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)));
    setEdges(to.edges.map((e) => (e.selected ? { ...e, selected: false } : e)));
  }
  const undo = () => restore(history.undo(now(), sameContent));
  const redo = () => restore(history.redo(now(), sameContent));

  // Soltar a seta em área vazia cria um card de texto ali, já ligado à origem.
  const onConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
      if (state.isValid || state.toNode || !state.fromNode || !state.fromHandle?.id) return;
      const pointer = 'changedTouches' in event ? event.changedTouches[0] : event;
      if (!pointer) return;
      const { node, edge } = newLinkedTextNode(
        { nodeId: state.fromNode.id, side: state.fromHandle.id },
        screenToFlowPosition({ x: pointer.clientX, y: pointer.clientY }),
      );
      record();
      setNodes((ns) => [
        ...ns.map((n) => (n.selected ? { ...n, selected: false } : n)),
        { ...node, selected: true },
      ]);
      setEdges((es) => [...es.map((e) => (e.selected ? { ...e, selected: false } : e)), edge]);
    },
    [record, screenToFlowPosition, setNodes, setEdges],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      record();
      setEdges((es) => addEdge(newEdge(c), es));
    },
    [setEdges, record],
  );

  // Digitar o rótulo é um passo só: o primeiro caractere grava, os seguintes não.
  const labelEditRef = useRef<string | null>(null);
  function patchSelectedEdge(patch: { label?: string; color?: string }) {
    if ('label' in patch) {
      if (labelEditRef.current !== selectedEdge?.id) record();
      labelEditRef.current = selectedEdge?.id ?? null;
    } else record();
    setEdges((es) => es.map((e) => (e.selected ? setEdgeRaw(e, patch) : e)));
  }

  function visibleCenter(): Point {
    const rect = wrapRef.current?.getBoundingClientRect();
    return rect
      ? screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
      : { x: 0, y: 0 };
  }

  // Sem `point` (posição na tela), o card vai para o centro da área visível.
  function addCard(make: (at: { x: number; y: number }) => FlowNode, point?: Point) {
    const center = point ? screenToFlowPosition(point) : visibleCenter();
    const card = make({ x: center.x - 120, y: center.y - 50 });
    record();
    setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), { ...card, selected: true }]);
  }

  const addTextCard = (point?: Point) =>
    addCard((at) => {
      const card = newTextNode(at);
      return { ...card, data: { ...card.data, editing: true } };
    }, point);

  // As cópias entram selecionadas, no lugar da seleção anterior.
  function insertCopies(copy: Snapshot) {
    record();
    setNodes((ns) => [
      ...ns.map((n) => (n.selected ? { ...n, selected: false } : n)),
      ...copy.nodes,
    ]);
    setEdges((es) => [
      ...es.map((e) => (e.selected ? { ...e, selected: false } : e)),
      ...copy.edges,
    ]);
  }
  const pickedCards = () => nodesRef.current.filter((n) => n.selected);

  function duplicate() {
    const picked = pickedCards();
    if (!picked.length) return false;
    insertCopies(cloneCards(picked, edgesRef.current, { x: 24, y: 24 }));
  }

  function copy() {
    const picked = pickedCards();
    if (!picked.length) return false;
    clipboard = { nodes: picked, edges: edgesRef.current };
  }

  function paste() {
    if (!clipboard) return false;
    const { nodes: from, edges: between } = clipboard;
    const box = from.reduce(
      (b, n) => ({
        x0: Math.min(b.x0, n.position.x),
        y0: Math.min(b.y0, n.position.y),
        x1: Math.max(b.x1, n.position.x + (n.width ?? n.data.raw.width)),
        y1: Math.max(b.y1, n.position.y + (n.height ?? n.data.raw.height)),
      }),
      { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity },
    );
    const center = visibleCenter();
    insertCopies(
      cloneCards(from, between, {
        x: center.x - (box.x0 + box.x1) / 2,
        y: center.y - (box.y0 + box.y1) / 2,
      }),
    );
  }

  function clearSelection() {
    setNodes((ns) => ns.map((n) => (n.selected ? { ...n, selected: false } : n)));
    setEdges((es) => es.map((e) => (e.selected ? { ...e, selected: false } : e)));
  }

  useCanvasShortcuts({
    t: () => addTextCard(),
    n: () => setPicking(true),
    '?': () => setHelp((v) => !v),
    escape: () => (help ? setHelp(false) : clearSelection()),
    'mod+z': undo,
    'mod+shift+z': redo,
    'mod+y': redo,
    'mod+d': duplicate,
    'mod+c': copy,
    'mod+v': paste,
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
    history.clear();
    syncHistory();
  }

  return (
    <RecordContext.Provider value={record}>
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
            onClick={() => void save(content)}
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
          onConnectEnd={onConnectEnd}
          onNodeDragStart={record}
          onBeforeDelete={async (deleted) => {
            record();
            return deleted;
          }}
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
                onBlur={() => {
                  labelEditRef.current = null;
                }}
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
                onChange={(color) => {
                  record();
                  setNodes((ns) => ns.map((n) => (n.selected ? setNodeRaw(n, { color }) : n)));
                }}
              />
            </div>
          )}
          <button
            type="button"
            aria-label="Desfazer"
            title="Desfazer (Ctrl+Z)"
            disabled={!canHistory.undo}
            onClick={undo}
            className="rounded-md border border-line bg-bg-alt p-1.5 text-fg hover:bg-hover disabled:opacity-40"
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            aria-label="Refazer"
            title="Refazer (Ctrl+Shift+Z)"
            disabled={!canHistory.redo}
            onClick={redo}
            className="rounded-md border border-line bg-bg-alt p-1.5 text-fg hover:bg-hover disabled:opacity-40"
          >
            <Redo2 size={14} />
          </button>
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
    </RecordContext.Provider>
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
