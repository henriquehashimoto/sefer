import { ArrowDown, ArrowUp, Plus, RefreshCw, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchGraph, type GraphData, type GraphNode } from '../api.ts';
import {
  type ColorGroup,
  DEFAULT_GRAPH_FILTERS,
  extractFolders,
  extractGraphTags,
  filterGraph,
  GROUP_COLOR_PRESETS,
  type GraphFilters,
  openGraphNode,
  resolveNodeColor,
} from './filter.ts';
import { GraphCanvas, type GraphPalette } from './GraphCanvas.tsx';

const GROUPS_STORAGE_KEY = 'sefer.graph.groups';
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

type GlobalGraphViewProps = {
  groups?: ColorGroup[];
  onGroupsChange?: (groups: ColorGroup[]) => void;
  onSelectNote: (path: string) => void;
  onCreateNote: (name: string) => void;
};

function readLegacyGroups(): ColorGroup[] {
  try {
    const raw = window.localStorage.getItem(GROUPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (g): g is ColorGroup =>
        typeof g === 'object' &&
        g !== null &&
        typeof (g as ColorGroup).id === 'string' &&
        (g as ColorGroup).id.length > 0 &&
        typeof (g as ColorGroup).query === 'string' &&
        typeof (g as ColorGroup).color === 'string' &&
        HEX_COLOR_RE.test((g as ColorGroup).color),
    );
  } catch {
    return [];
  }
}

export function resolveInitialGraphGroups(vaultGroups: ColorGroup[] | undefined): {
  groups: ColorGroup[];
  shouldPersist: boolean;
} {
  if (vaultGroups !== undefined) {
    return { groups: vaultGroups, shouldPersist: false };
  }
  const legacy = readLegacyGroups();
  if (legacy.length > 0) {
    return { groups: legacy, shouldPersist: true };
  }
  return { groups: [], shouldPersist: false };
}

export function clearLegacyGraphGroups(): void {
  try {
    window.localStorage.removeItem(GROUPS_STORAGE_KEY);
  } catch {
    // Storage indisponível
  }
}

export function GlobalGraphView({
  groups: controlledGroups,
  onGroupsChange,
  onSelectNote,
  onCreateNote,
}: GlobalGraphViewProps) {
  const [data, setData] = useState<GraphData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [filters, setFilters] = useState<GraphFilters>(DEFAULT_GRAPH_FILTERS);
  const [internalGroups, setInternalGroups] = useState<ColorGroup[]>(() => controlledGroups ?? []);

  const isControlled = controlledGroups !== undefined && onGroupsChange !== undefined;
  const groups = isControlled ? controlledGroups : internalGroups;

  const updateGroups = useCallback(
    (updater: (prev: ColorGroup[]) => ColorGroup[]) => {
      if (isControlled) {
        onGroupsChange(updater(controlledGroups));
      } else {
        setInternalGroups(updater);
      }
    },
    [controlledGroups, isControlled, onGroupsChange],
  );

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

  const folders = useMemo(() => (data ? extractFolders(data.nodes) : []), [data]);
  const tags = useMemo(() => (data ? extractGraphTags(data.nodes) : []), [data]);
  const filtered = useMemo(() => (data ? filterGraph(data, filters) : null), [data, filters]);

  const getNodeColor = useCallback(
    (node: GraphNode, palette: GraphPalette) => resolveNodeColor(node, groups, palette),
    [groups],
  );

  const handleSelectNode = useCallback(
    (node: GraphNode) => openGraphNode(node, onSelectNote, onCreateNote),
    [onCreateNote, onSelectNote],
  );

  function addGroup() {
    const color = GROUP_COLOR_PRESETS[groups.length % GROUP_COLOR_PRESETS.length] ?? '#b45309';
    updateGroups((prev) => [...prev, { id: `${Date.now()}-${prev.length}`, query: '', color }]);
  }

  function updateGroup(id: string, patch: Partial<Pick<ColorGroup, 'query' | 'color'>>) {
    updateGroups((prev) => prev.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  }

  function moveGroup(index: number, delta: -1 | 1) {
    updateGroups((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const current = next[index];
      const swap = next[target];
      if (!current || !swap) return prev;
      next[index] = swap;
      next[target] = current;
      return next;
    });
  }

  function removeGroup(id: string) {
    updateGroups((prev) => prev.filter((g) => g.id !== id));
  }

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

  if (!data || !filtered) {
    return (
      <div className="grid flex-1 place-items-center text-sm text-muted">Carregando grafo…</div>
    );
  }

  const noteWord = filtered.nodes.length === 1 ? 'nota' : 'notas';
  const edgeWord = filtered.edges.length === 1 ? 'conexão' : 'conexões';

  return (
    <div className="relative flex-1 overflow-hidden">
      {filtered.nodes.length === 0 ? (
        <div className="grid h-full place-items-center p-8 text-center">
          <div className="space-y-2">
            <h1 className="font-reading text-2xl text-fg">
              {data.nodes.length === 0 ? 'Grafo vazio' : 'Nenhuma nota corresponde aos filtros'}
            </h1>
            <p className="text-sm text-muted">
              {data.nodes.length === 0
                ? 'Crie algumas notas com [[wikilinks]] para vê-las aqui.'
                : 'Ajuste ou limpe os filtros no painel ao lado.'}
            </p>
          </div>
        </div>
      ) : (
        <GraphCanvas
          data={filtered}
          getNodeColor={getNodeColor}
          onSelectNode={handleSelectNode}
          testId="global-graph-canvas"
        />
      )}

      {/* Botão flutuante para abrir painel quando recolhido */}
      {!panelOpen && (
        <button
          type="button"
          aria-label="Abrir controles do grafo"
          onClick={() => setPanelOpen(true)}
          className="absolute top-4 right-4 z-20 flex items-center gap-1.5 rounded-lg border border-line bg-bg-alt/95 px-3 py-2 text-xs font-medium text-fg shadow-md backdrop-blur-xs hover:bg-hover"
        >
          <SlidersHorizontal size={14} />
          Filtros
        </button>
      )}

      {/* Painel flutuante de filtros e grupos */}
      {panelOpen && (
        <aside
          aria-label="Controles do grafo"
          className="absolute top-4 right-4 z-20 flex max-h-[calc(100%-6rem)] w-72 flex-col overflow-hidden rounded-xl border border-line bg-bg-alt/95 shadow-lg backdrop-blur-xs"
        >
          <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
            <div>
              <h2 className="text-xs font-semibold tracking-wider text-muted uppercase">Grafo</h2>
              <p data-testid="graph-stats" className="text-xs text-fg">
                {filtered.nodes.length} {noteWord} · {filtered.edges.length} {edgeWord}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                title="Recarregar grafo"
                aria-label="Recarregar grafo"
                onClick={() => void load()}
                className="rounded p-1 text-muted hover:bg-hover hover:text-fg"
              >
                <RefreshCw size={14} />
              </button>
              <button
                type="button"
                title="Recolher controles"
                aria-label="Recolher controles do grafo"
                onClick={() => setPanelOpen(false)}
                className="rounded p-1 text-muted hover:bg-hover hover:text-fg"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          <div className="space-y-4 overflow-auto p-3.5 text-xs">
            {/* Seção Filtros */}
            <section className="space-y-2.5">
              <h3 className="font-semibold tracking-wider text-muted uppercase">Filtros</h3>

              <input
                type="search"
                aria-label="Filtrar notas no grafo"
                placeholder="Buscar título, caminho ou tag…"
                value={filters.query}
                onChange={(e) => setFilters((f) => ({ ...f, query: e.target.value }))}
                className="w-full rounded-md border border-line bg-bg px-2.5 py-1.5 text-xs text-fg outline-none focus:border-accent"
              />

              <label className="block space-y-1">
                <span className="text-muted">Pasta</span>
                <select
                  aria-label="Filtrar por pasta"
                  value={filters.folder}
                  onChange={(e) => setFilters((f) => ({ ...f, folder: e.target.value }))}
                  className="w-full rounded-md border border-line bg-bg px-2 py-1.5 text-xs text-fg outline-none focus:border-accent"
                >
                  <option value="">Todas as pastas</option>
                  {folders.map((folder) => (
                    <option key={folder} value={folder}>
                      {folder}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-muted">Tag</span>
                <select
                  aria-label="Filtrar por tag"
                  value={filters.tag}
                  onChange={(e) => setFilters((f) => ({ ...f, tag: e.target.value }))}
                  className="w-full rounded-md border border-line bg-bg px-2 py-1.5 text-xs text-fg outline-none focus:border-accent"
                >
                  <option value="">Todas as tags</option>
                  {tags.map((tag) => (
                    <option key={tag} value={tag}>
                      #{tag}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-fg">
                <input
                  type="checkbox"
                  checked={filters.showOrphans}
                  onChange={(e) => setFilters((f) => ({ ...f, showOrphans: e.target.checked }))}
                  className="accent-accent"
                />
                Mostrar órfãos
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-fg">
                <input
                  type="checkbox"
                  checked={filters.showUnresolved}
                  onChange={(e) => setFilters((f) => ({ ...f, showUnresolved: e.target.checked }))}
                  className="accent-accent"
                />
                Mostrar notas não criadas
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-fg">
                <input
                  type="checkbox"
                  checked={filters.showEventNotes}
                  onChange={(e) => setFilters((f) => ({ ...f, showEventNotes: e.target.checked }))}
                  className="accent-accent"
                />
                Mostrar notas de eventos
              </label>
            </section>

            {/* Seção Grupos de cores */}
            <section className="space-y-2 border-t border-line pt-3">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold tracking-wider text-muted uppercase">Grupos</h3>
                <button
                  type="button"
                  onClick={addGroup}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-accent hover:bg-hover"
                >
                  <Plus size={12} />
                  Novo grupo
                </button>
              </div>

              {groups.length === 0 ? (
                <p className="text-[11px] text-muted">
                  Use regras como <code className="font-mono">tag:sefer</code>,{' '}
                  <code className="font-mono">path:Projetos</code> ou{' '}
                  <code className="font-mono">type:event</code> para colorir grupos.
                </p>
              ) : (
                <ul className="space-y-2">
                  {groups.map((group, idx) => (
                    <li key={group.id} className="space-y-1">
                      <div className="flex items-center gap-1">
                        <input
                          type="color"
                          aria-label={`Cor do grupo ${idx + 1}`}
                          value={group.color}
                          onChange={(e) => updateGroup(group.id, { color: e.target.value })}
                          className="h-6 w-6 shrink-0 cursor-pointer rounded border border-line bg-transparent p-0.5"
                        />
                        <input
                          type="text"
                          aria-label={`Regra do grupo ${idx + 1}`}
                          placeholder="tag:sefer ou path:Daily"
                          value={group.query}
                          onChange={(e) => updateGroup(group.id, { query: e.target.value })}
                          className="min-w-0 flex-1 rounded border border-line bg-bg px-2 py-1 text-xs text-fg outline-none focus:border-accent"
                        />
                        <button
                          type="button"
                          title="Subir prioridade"
                          aria-label={`Subir grupo ${idx + 1}`}
                          disabled={idx === 0}
                          onClick={() => moveGroup(idx, -1)}
                          className="rounded p-1 text-muted hover:bg-hover hover:text-fg disabled:opacity-30"
                        >
                          <ArrowUp size={11} />
                        </button>
                        <button
                          type="button"
                          title="Descer prioridade"
                          aria-label={`Descer grupo ${idx + 1}`}
                          disabled={idx === groups.length - 1}
                          onClick={() => moveGroup(idx, 1)}
                          className="rounded p-1 text-muted hover:bg-hover hover:text-fg disabled:opacity-30"
                        >
                          <ArrowDown size={11} />
                        </button>
                        <button
                          type="button"
                          title="Remover grupo"
                          aria-label={`Remover grupo ${idx + 1}`}
                          onClick={() => removeGroup(group.id)}
                          className="rounded p-1 text-muted hover:bg-hover hover:text-danger"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                      <div className="flex items-center gap-1 pl-7">
                        {GROUP_COLOR_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            aria-label={`Aplicar cor ${preset} ao grupo ${idx + 1}`}
                            onClick={() => updateGroup(group.id, { color: preset })}
                            style={{ backgroundColor: preset }}
                            className={`h-3.5 w-3.5 rounded-full border ${
                              group.color.toLowerCase() === preset
                                ? 'border-fg scale-110'
                                : 'border-line'
                            }`}
                          />
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </aside>
      )}
    </div>
  );
}
