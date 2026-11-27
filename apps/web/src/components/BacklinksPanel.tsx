import { Link2 } from 'lucide-react';
import type { Backlink } from '../api.ts';

export function BacklinksPanel({
  backlinks,
  onSelect,
}: {
  backlinks: Backlink[];
  onSelect: (path: string) => void;
}) {
  return (
    <aside
      aria-label="Painel de contexto"
      className="flex h-full w-64 shrink-0 flex-col border-l border-line bg-bg-alt"
    >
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
      <div className="border-t border-line px-3 py-3 text-xs text-faint">
        Grafo local e mini calendário chegam nas próximas fases.
      </div>
    </aside>
  );
}
