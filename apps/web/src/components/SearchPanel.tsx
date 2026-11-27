import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { type SearchHit, searchNotes } from '../api.ts';

function renderSnippet(snippet: string) {
  const parts = snippet.split(/(<mark>.*?<\/mark>)/g);
  return parts.map((part, idx) => {
    const key = `${idx}-${part.slice(0, 8)}`;
    if (part.startsWith('<mark>') && part.endsWith('</mark>')) {
      return <mark key={key}>{part.slice(6, -7)}</mark>;
    }
    return <span key={key}>{part}</span>;
  });
}

export function SearchPanel({ onSelect }: { onSelect: (path: string) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      setLoading(true);
      searchNotes(trimmed)
        .then((res) => {
          if (!cancelled) setResults(res.results);
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line px-3 py-2.5">
        <span className="text-xs font-semibold tracking-wider text-muted uppercase">Busca</span>
        <div className="relative mt-2">
          <Search size={14} className="pointer-events-none absolute top-2.5 left-2.5 text-muted" />
          <input
            type="search"
            aria-label="Buscar nas notas"
            placeholder="Buscar texto, título ou tag…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full rounded-md border border-line bg-bg py-1.5 pr-2 pl-8 text-sm outline-none focus:border-accent"
          />
        </div>
      </div>
      <div className="flex-1 overflow-auto p-2">
        {loading && <p className="px-2 py-2 text-xs text-muted">Buscando…</p>}
        {!loading && query.trim() && results.length === 0 && (
          <p className="px-2 py-2 text-xs text-muted">Nenhum resultado encontrado.</p>
        )}
        <ul className="space-y-1">
          {results.map((hit) => (
            <li key={hit.path}>
              <button
                type="button"
                onClick={() => onSelect(hit.path)}
                className="w-full rounded-md p-2 text-left hover:bg-hover"
              >
                <div className="truncate text-sm font-medium text-fg">{hit.title}</div>
                <div className="truncate text-xs text-faint">{hit.path}</div>
                {hit.snippet && (
                  <p className="mt-1 line-clamp-2 text-xs text-muted">
                    {renderSnippet(hit.snippet)}
                  </p>
                )}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
