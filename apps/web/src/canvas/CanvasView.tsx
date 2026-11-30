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
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchCanvas, type NoteSummary } from '../api.ts';
import { ConflictModal } from '../components/ConflictModal.tsx';
import { QuickSwitcher } from '../components/QuickSwitcher.tsx';
import { STATUS_LABEL } from '../saveStatus.ts';
import { CanvasToolbar } from './CanvasToolbar.tsx';
import { NoteCard, OpenNoteContext, OtherCard, RecordContext, TextCard } from './cards.tsx';
import { createHistory } from './history.ts';
import {
  type CanvasDoc,
  cloneCards,
  cloneCardsCentered,
  colorOf,
  connectionDropFrom,
  type FlowEdge,
  type FlowNode,
  fromFlow,
  newEdge,
  newLinkedTextNode,
  newNoteNode,
  newTextNode,
  type Point,
  parseCanvas,
  setEdgeRaw,
  setNodeRaw,
  toFlow,
} from './jsonCanvas.ts';
import { useCanvasShortcuts } from './shortcuts.ts';
import { useCanvasAutosave } from './useCanvasAutosave.ts';

const NODE_TYPES = { text: TextCard, note: NoteCard, other: OtherCard };
const COPY_OFFSET = 24;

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

function deselectAll<T extends { selected?: boolean }>(items: T[]): T[] {
  return items.map((item) => (item.selected ? { ...item, selected: false } : item));
}

type Loaded = { doc: CanvasDoc; hash: string };
type Snapshot = { nodes: FlowNode[]; edges: FlowEdge[] };
type Clipboard = Snapshot & {
  lastPaste: { path: string; x: number; y: number; count: number } | null;
};

// Área de transferência do canvas: vale entre canvases na mesma sessão (não usa a do sistema).
let clipboard: Clipboard | null = null;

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
  const start = useMemo(() => toFlow(initial.doc), [initial.doc]);
  const initialContent = useMemo(
    () => fromFlow(initial.doc, start.nodes, start.edges),
    [initial.doc, start],
  );
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(start.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<FlowEdge>(start.edges);
  const [picking, setPicking] = useState(false);
  const [help, setHelp] = useState(false);
  const { screenToFlowPosition } = useReactFlow();
  const wrapRef = useRef<HTMLDivElement>(null);

  const { status, conflict, serialize, retry, keepLocal, resetToDisk } = useCanvasAutosave({
    path,
    initialDoc: initial.doc,
    initialHash: initial.hash,
    initialContent,
    nodes,
    edges,
  });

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

  const displayEdges = useMemo(() => edges.map(withDisplay), [edges]);
  const selectedNodes = nodes.filter((n) => n.selected);
  const selectedEdge =
    edges.filter((e) => e.selected).length === 1 ? edges.find((e) => e.selected) : undefined;

  const labelEditRef = useRef<string | null>(null);
  const currentSnapshot = () => snapshotOf(nodesRef.current, edgesRef.current);
  const record = useCallback(() => {
    history.push(snapshotOf(nodesRef.current, edgesRef.current));
    syncHistory();
  }, [history, syncHistory]);

  const sameContent = (a: Snapshot, b: Snapshot) =>
    serialize(a.nodes, a.edges) === serialize(b.nodes, b.edges);
  function restore(to: Snapshot | undefined) {
    labelEditRef.current = null;
    syncHistory();
    if (!to) return;
    setNodes(deselectAll(to.nodes));
    setEdges(deselectAll(to.edges));
  }
  const undo = () => restore(history.undo(currentSnapshot(), sameContent));
  const redo = () => restore(history.redo(currentSnapshot(), sameContent));

  // Soltar a seta em área vazia cria um card de texto ali, já ligado à origem.
  const onConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
      const drop = connectionDropFrom(event, state);
      if (!drop) return;
      const { node, edge } = newLinkedTextNode(
        { nodeId: drop.nodeId, side: drop.side },
        screenToFlowPosition(drop.client),
      );
      record();
      setNodes((ns) => [...deselectAll(ns), { ...node, selected: true }]);
      setEdges((es) => [...deselectAll(es), edge]);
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
  // Mudar a cor zera o agrupamento (no Safari, clicar num botão não dispara blur no input).
  function patchSelectedEdge(patch: { label?: string; color?: string }) {
    if ('label' in patch) {
      if (labelEditRef.current !== selectedEdge?.id) record();
      labelEditRef.current = selectedEdge?.id ?? null;
    } else {
      labelEditRef.current = null;
      record();
    }
    setEdges((es) => es.map((e) => (e.selected ? setEdgeRaw(e, patch) : e)));
  }

  function visibleCenter(): Point {
    const rect = wrapRef.current?.getBoundingClientRect();
    return rect
      ? screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
      : { x: 0, y: 0 };
  }

  // Sem `point` (posição na tela), o card vai para o centro da área visível.
  function addCard(make: (at: Point) => FlowNode, point?: Point) {
    const center = point ? screenToFlowPosition(point) : visibleCenter();
    const card = make({ x: center.x - 120, y: center.y - 50 });
    record();
    setNodes((ns) => [...deselectAll(ns), { ...card, selected: true }]);
    setEdges(deselectAll);
  }

  const addTextCard = (point?: Point) =>
    addCard((at) => {
      const card = newTextNode(at);
      return { ...card, data: { ...card.data, editing: true } };
    }, point);

  // As cópias entram selecionadas, no lugar da seleção anterior.
  function insertCopies(copy: Snapshot) {
    record();
    setNodes((ns) => [...deselectAll(ns), ...copy.nodes]);
    setEdges((es) => [...deselectAll(es), ...copy.edges]);
  }
  const pickedCards = () => nodesRef.current.filter((n) => n.selected);

  function duplicate() {
    const picked = pickedCards();
    if (!picked.length) return false;
    insertCopies(cloneCards(picked, edgesRef.current, { x: COPY_OFFSET, y: COPY_OFFSET }));
  }

  function copy() {
    // Se há texto selecionado na página, deixa o navegador copiar o texto.
    if (window.getSelection()?.toString()) return false;
    const picked = pickedCards();
    if (!picked.length) return false;
    const ids = new Set(picked.map((n) => n.id));
    const internalEdges = edgesRef.current.filter((e) => ids.has(e.source) && ids.has(e.target));
    clipboard = { nodes: picked, edges: internalEdges, lastPaste: null };
  }

  function paste() {
    if (!clipboard) return false;
    const center = visibleCenter();
    const cx = Math.round(center.x);
    const cy = Math.round(center.y);
    const prev = clipboard.lastPaste;
    const step = prev && prev.path === path && prev.x === cx && prev.y === cy ? prev.count : 0;
    clipboard.lastPaste = { path, x: cx, y: cy, count: step + 1 };
    const stagger = step * COPY_OFFSET;
    insertCopies(
      cloneCardsCentered(clipboard.nodes, clipboard.edges, center, { x: stagger, y: stagger }),
    );
  }

  function clearSelection() {
    setNodes(deselectAll);
    setEdges(deselectAll);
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
    resetToDisk(doc, hash, fromFlow(doc, flow.nodes, flow.edges));
    setNodes(flow.nodes);
    setEdges(flow.edges);
    labelEditRef.current = null;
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
            onClick={retry}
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
        <CanvasToolbar
          selectedEdge={selectedEdge}
          selectedNodes={selectedNodes}
          canUndo={canHistory.undo}
          canRedo={canHistory.redo}
          help={help}
          onAddText={() => addTextCard()}
          onPickNote={() => setPicking(true)}
          onPatchEdge={patchSelectedEdge}
          onEdgeLabelBlur={() => {
            labelEditRef.current = null;
          }}
          onColorNodes={(color) => {
            record();
            setNodes((ns) => ns.map((n) => (n.selected ? setNodeRaw(n, { color }) : n)));
          }}
          onUndo={undo}
          onRedo={redo}
          onToggleHelp={() => setHelp((v) => !v)}
        />
        <QuickSwitcher
          open={picking}
          notes={notes}
          onClose={() => setPicking(false)}
          onSelect={(file) => addCard((at) => newNoteNode(file, at))}
        />
        {conflict && (
          <ConflictModal
            conflict={conflict}
            onKeepLocal={keepLocal}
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
