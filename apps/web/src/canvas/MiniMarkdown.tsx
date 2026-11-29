import type { ReactNode } from 'react';

// shortcut: só título, lista, **negrito**, *itálico* e `código`; sem links/tabelas, trocar por um parser real se precisar.
const INLINE_RE = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;

function inline(text: string): ReactNode[] {
  return text.split(INLINE_RE).map((part, i) => {
    const key = `${i}-${part}`;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4)
      return <strong key={key}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2)
      return (
        <code key={key} className="rounded bg-hover px-1 font-mono text-[0.85em]">
          {part.slice(1, -1)}
        </code>
      );
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2)
      return <em key={key}>{part.slice(1, -1)}</em>;
    return part;
  });
}

export function MiniMarkdown({ text }: { text: string }) {
  return (
    <div className="space-y-1 text-sm break-words text-fg">
      {text.split('\n').map((line, i) => {
        const key = `${i}-${line}`;
        const heading = /^(#{1,3})\s+(.*)$/.exec(line);
        if (heading?.[2] !== undefined)
          return (
            <p key={key} className="text-base font-semibold">
              {inline(heading[2])}
            </p>
          );
        const item = /^\s*[-*]\s+(.*)$/.exec(line);
        if (item?.[1] !== undefined)
          return (
            <p key={key} className="pl-4 -indent-3">
              • {inline(item[1])}
            </p>
          );
        return line.trim() ? <p key={key}>{inline(line)}</p> : <div key={key} className="h-2" />;
      })}
    </div>
  );
}
