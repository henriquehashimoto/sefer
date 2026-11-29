import { CalendarDays, Link2 } from 'lucide-react';
import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { Backlink, NoteSummary } from '../api.ts';
import { DayAgenda } from '../calendar/DayAgenda.tsx';
import type { OpenEventNoteHandler } from '../calendar/hooks.tsx';
import { MiniCalendar } from '../calendar/MiniCalendar.tsx';
import { LocalGraphWidget } from '../graph/LocalGraphWidget.tsx';

type ContextTab = 'agenda' | 'backlinks';
const TAB_KEY = 'sefer.contextTab';
const WIDTH_KEY = 'sefer.contextPanelWidth';
const MIN_WIDTH = 240;
const MAX_WIDTH = 560;
const DEFAULT_WIDTH = 256;
const KEY_STEP = 16;
const DAILY_PATH_RE = /^Daily\/(\d{4}-\d{2}-\d{2})\.md$/;

function readTab(): ContextTab {
  try {
    return localStorage.getItem(TAB_KEY) === 'agenda' ? 'agenda' : 'backlinks';
  } catch {
    return 'backlinks';
  }
}

const clampWidth = (w: number) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(w)));

function readWidth(): number {
  try {
    const stored = Number(localStorage.getItem(WIDTH_KEY));
    return stored > 0 ? clampWidth(stored) : DEFAULT_WIDTH;
  } catch {
    return DEFAULT_WIDTH;
  }
}

const tabClass = (active: boolean) =>
  `flex flex-1 items-center justify-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold tracking-wider uppercase ${
    active ? 'border-accent text-fg' : 'border-transparent text-muted hover:text-fg'
  }`;

export function ContextPanel({
  activePath,
  notes,
  graphRevision,
  backlinks,
  hiddenCalendars,
  requestedAgenda = null,
  onSelect,
  onCreateNote,
  onSelectDailyDate,
  onOpenCalendar,
  onOpenEventNote,
}: {
  activePath: string | null;
  notes: NoteSummary[];
  graphRevision: number;
  backlinks: Backlink[];
  hiddenCalendars: string[];
  requestedAgenda?: { date: string | null; seq: number } | null;
  onSelect: (path: string) => void;
  onCreateNote: (name: string) => void;
  onSelectDailyDate: (date: string) => void;
  onOpenCalendar: () => void;
  onOpenEventNote?: OpenEventNoteHandler;
}) {
  const [tab, setTab] = useState(readTab);
  const [agendaSync, setAgendaSync] = useState<{ date: string; seq: number } | null>(null);

  const [width, setWidth] = useState(readWidth);
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef({ x: 0, width: 0 });

  const resize = useCallback((next: number) => {
    const clamped = clampWidth(next);
    setWidth(clamped);
    try {
      localStorage.setItem(WIDTH_KEY, String(clamped));
    } catch {
      // Sem storage (aba privada): a largura vale só nesta sessão.
    }
  }, []);

  // Se o painel sair da tela no meio do arrasto, devolve a seleção de texto
  useEffect(
    () => () => {
      document.body.style.userSelect = '';
    },
    [],
  );

  function endDrag() {
    document.body.style.userSelect = '';
    setDragging(false);
  }

  function handleEdgeDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    // A captura mantém o arrasto vivo sobre o editor e o grafo, mesmo com o mouse rápido
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStart.current = { x: e.clientX, width };
    // Síncrono: um efeito só rodaria depois do render, tarde para barrar a seleção no editor
    document.body.style.userSelect = 'none';
    setDragging(true);
  }

  function handleEdgeMove(e: PointerEvent<HTMLDivElement>) {
    if (!dragging) return;
    // A borda fica à esquerda: arrastar para a esquerda alarga o painel
    resize(dragStart.current.width + dragStart.current.x - e.clientX);
  }

  function handleEdgeKey(e: KeyboardEvent<HTMLDivElement>) {
    // Mover a borda para a esquerda alarga o painel
    if (e.key === 'ArrowLeft') resize(width + KEY_STEP);
    else if (e.key === 'ArrowRight') resize(width - KEY_STEP);
    else return;
    e.preventDefault();
  }

  const select = useCallback((next: ContextTab) => {
    setTab(next);
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      // Sem storage (aba privada): a escolha vale só nesta sessão.
    }
  }, []);

  useEffect(() => {
    if (!requestedAgenda) return;
    select('agenda');
    if (requestedAgenda.date) {
      const targetDate = requestedAgenda.date;
      setAgendaSync((prev) => ({ date: targetDate, seq: (prev?.seq ?? 0) + 1 }));
    }
  }, [requestedAgenda, select]);

  const existingDailyDates = useMemo(() => {
    const dates = new Set<string>();
    for (const note of notes) {
      const match = DAILY_PATH_RE.exec(note.path);
      if (match?.[1]) dates.add(match[1]);
    }
    return dates;
  }, [notes]);

  const activeDailyDate = activePath ? (DAILY_PATH_RE.exec(activePath)?.[1] ?? null) : null;

  function handleSelectDailyDate(date: string) {
    setAgendaSync((prev) => ({ date, seq: (prev?.seq ?? 0) + 1 }));
    onSelectDailyDate(date);
  }

  return (
    <aside
      aria-label="Painel de contexto"
      style={{ width }}
      className="relative flex h-full shrink-0 flex-col border-l border-line bg-bg-alt"
    >
      {/* biome-ignore lint/a11y/useSemanticElements: <hr> não aceita foco nem eventos de ponteiro; o separador é focável de propósito */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Redimensionar painel direito"
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        aria-valuenow={width}
        tabIndex={0}
        title="Arraste para redimensionar. Duplo clique restaura a largura padrão."
        onPointerDown={handleEdgeDown}
        onPointerMove={handleEdgeMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onDoubleClick={() => resize(DEFAULT_WIDTH)}
        onKeyDown={handleEdgeKey}
        className={`absolute inset-y-0 -left-[3px] z-20 w-[6px] cursor-col-resize touch-none transition-colors hover:bg-accent/40 focus-visible:bg-accent/60 focus-visible:outline-none ${
          dragging ? 'bg-accent/60' : ''
        }`}
      />
      <div role="tablist" aria-label="Seções do painel" className="flex border-b border-line">
        <button
          type="button"
          role="tab"
          id="context-tab-agenda"
          aria-controls="context-panel-agenda"
          aria-selected={tab === 'agenda'}
          className={tabClass(tab === 'agenda')}
          onClick={() => select('agenda')}
        >
          <CalendarDays size={14} /> Agenda
        </button>
        <button
          type="button"
          role="tab"
          id="context-tab-backlinks"
          aria-controls="context-panel-backlinks"
          aria-selected={tab === 'backlinks'}
          className={tabClass(tab === 'backlinks')}
          onClick={() => select('backlinks')}
        >
          <Link2 size={14} /> Backlinks
        </button>
      </div>

      {tab === 'agenda' ? (
        <div
          role="tabpanel"
          id="context-panel-agenda"
          aria-labelledby="context-tab-agenda"
          className="flex min-h-0 flex-1 flex-col"
        >
          <MiniCalendar
            existingDates={existingDailyDates}
            activeDate={activeDailyDate}
            onSelectDate={handleSelectDailyDate}
          />
          <DayAgenda
            hiddenCalendars={hiddenCalendars}
            selectedDate={agendaSync?.date ?? null}
            selectedDateSeq={agendaSync?.seq ?? 0}
            onOpenCalendar={onOpenCalendar}
            onOpenEventNote={onOpenEventNote}
          />
        </div>
      ) : (
        <div
          role="tabpanel"
          id="context-panel-backlinks"
          aria-labelledby="context-tab-backlinks"
          className="flex min-h-0 flex-1 flex-col"
        >
          <LocalGraphWidget
            activePath={activePath}
            revision={graphRevision}
            onSelectNote={onSelect}
            onCreateNote={onCreateNote}
          />
          <div className="flex items-center gap-1.5 border-b border-line px-3 py-2.5">
            <Link2 size={14} className="text-muted" />
            <span className="text-xs font-semibold tracking-wider text-muted uppercase">
              Backlinks ({backlinks.length})
            </span>
          </div>
          <div className="flex-1 overflow-auto p-2">
            {backlinks.length === 0 ? (
              <p className="px-2 py-3 text-xs text-muted">Nenhuma nota aponta para esta ainda.</p>
            ) : (
              <ul className="space-y-1.5">
                {backlinks.map((bl) => (
                  <li key={`${bl.sourcePath}:${bl.lineNumber}`}>
                    <button
                      type="button"
                      onClick={() => onSelect(bl.sourcePath)}
                      className="w-full rounded-md border border-transparent p-2 text-left hover:border-line hover:bg-hover"
                    >
                      <div className="truncate text-sm font-medium text-fg">{bl.sourceTitle}</div>
                      <p className="mt-0.5 line-clamp-2 text-xs text-muted">{bl.lineText}</p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
