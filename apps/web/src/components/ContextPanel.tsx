import { CalendarDays, Link2 } from 'lucide-react';
import { useState } from 'react';
import type { Backlink } from '../api.ts';
import { DayAgenda } from '../calendar/DayAgenda.tsx';
import type { OpenEventNoteHandler } from '../calendar/hooks.tsx';
import { LocalGraphWidget } from '../graph/LocalGraphWidget.tsx';

type ContextTab = 'agenda' | 'backlinks';
const TAB_KEY = 'sefer.contextTab';

function readTab(): ContextTab {
  try {
    return localStorage.getItem(TAB_KEY) === 'agenda' ? 'agenda' : 'backlinks';
  } catch {
    return 'backlinks';
  }
}

const tabClass = (active: boolean) =>
  `flex flex-1 items-center justify-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold tracking-wider uppercase ${
    active ? 'border-accent text-fg' : 'border-transparent text-muted hover:text-fg'
  }`;

export function ContextPanel({
  activePath,
  graphRevision,
  backlinks,
  hiddenCalendars,
  onSelect,
  onCreateNote,
  onOpenCalendar,
  onOpenEventNote,
}: {
  activePath: string | null;
  graphRevision: number;
  backlinks: Backlink[];
  hiddenCalendars: string[];
  onSelect: (path: string) => void;
  onCreateNote: (name: string) => void;
  onOpenCalendar: () => void;
  onOpenEventNote?: OpenEventNoteHandler;
}) {
  const [tab, setTab] = useState(readTab);

  const select = (next: ContextTab) => {
    setTab(next);
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      // Sem storage (aba privada): a escolha vale só nesta sessão.
    }
  };

  return (
    <aside
      aria-label="Painel de contexto"
      className="flex h-full w-64 shrink-0 flex-col border-l border-line bg-bg-alt"
    >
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
          <DayAgenda
            hiddenCalendars={hiddenCalendars}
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
