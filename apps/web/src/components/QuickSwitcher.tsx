import { FilePlus, FileText, Search } from 'lucide-react';
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import type { NoteSummary } from '../api.ts';

type QuickSwitcherProps = {
  open: boolean;
  notes: NoteSummary[];
  onClose: () => void;
  onSelect: (path: string) => void;
  onCreate?: (name: string) => void;
};

export function QuickSwitcher({ open, notes, onClose, onSelect, onCreate }: QuickSwitcherProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return notes.slice(0, 12);
    return notes
      .filter((n) =>
        [n.title, n.path, ...n.aliases].some((field) => field.toLowerCase().includes(q)),
      )
      .slice(0, 12);
  }, [notes, query]);

  const trimmed = query.trim();
  const exactExists = matches.some(
    (n) =>
      n.path.toLowerCase() === `${trimmed.toLowerCase()}.md` ||
      n.title.toLowerCase() === trimmed.toLowerCase(),
  );
  const canCreate = Boolean(onCreate) && Boolean(trimmed) && !exactExists;
  const totalItems = matches.length + (canCreate ? 1 : 0);

  if (!open) return null;

  function choose(index: number) {
    if (index < matches.length) {
      const target = matches[index];
      if (target) {
        onSelect(target.path);
        onClose();
      }
      return;
    }
    if (canCreate) {
      onCreate?.(trimmed);
      onClose();
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => (totalItems === 0 ? 0 : (i + 1) % totalItems));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => (totalItems === 0 ? 0 : (i - 1 + totalItems) % totalItems));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(selectedIndex);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Abrir nota rapidamente"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 pt-24"
    >
      <button
        type="button"
        aria-label="Fechar busca rápida"
        onClick={onClose}
        className="fixed inset-0 cursor-default"
      />
      <div className="relative z-10 w-full max-w-lg overflow-hidden rounded-xl border border-line bg-bg-alt shadow-2xl">
        <div className="flex items-center gap-2 border-b border-line px-3.5 py-2.5">
          <Search size={16} className="text-muted" />
          <input
            ref={inputRef}
            type="text"
            aria-label="Ir para nota"
            placeholder="Ir para nota ou criar nova…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            className="w-full bg-transparent text-sm text-fg outline-none placeholder:text-muted"
          />
          <kbd className="rounded border border-line px-1.5 py-0.5 text-[10px] text-muted">ESC</kbd>
        </div>
        <ul className="max-h-80 overflow-auto p-1.5">
          {matches.map((note, idx) => (
            <li key={note.path}>
              <button
                type="button"
                onClick={() => choose(idx)}
                className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm ${
                  idx === selectedIndex ? 'bg-accent text-bg' : 'text-fg hover:bg-hover'
                }`}
              >
                <FileText size={14} className="shrink-0 opacity-75" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{note.title}</div>
                  <div className="truncate text-xs opacity-70">{note.path}</div>
                </div>
              </button>
            </li>
          ))}
          {canCreate && (
            <li>
              <button
                type="button"
                onClick={() => choose(matches.length)}
                className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm ${
                  selectedIndex === matches.length ? 'bg-accent text-bg' : 'text-fg hover:bg-hover'
                }`}
              >
                <FilePlus size={14} className="shrink-0 opacity-75" />
                <span>Criar nota “{trimmed}”</span>
              </button>
            </li>
          )}
          {totalItems === 0 && (
            <li className="px-3 py-4 text-center text-xs text-muted">Nenhuma nota encontrada.</li>
          )}
        </ul>
      </div>
    </div>
  );
}
