import { stripMd } from '@sefer/markdown';
import {
  CalendarCheck,
  ChevronDown,
  ChevronRight,
  FilePlus,
  FileText,
  Folder,
  FolderPlus,
  Pencil,
  Trash2,
  Workflow,
} from 'lucide-react';
import { useState } from 'react';
import type { TreeNode } from '../api.ts';

type FileTreeProps = {
  tree: TreeNode[];
  activePath: string | null;
  onSelect: (path: string) => void;
  onOpenTodayNote?: () => void;
  onCreateNote: () => void;
  onCreateCanvas: () => void;
  onCreateFolder: () => void;
  onRenameNote: (path: string) => void;
  onDeleteNote: (path: string) => void;
};

function TreeBranch({
  nodes,
  depth,
  activePath,
  expanded,
  onToggle,
  onSelect,
  onRenameNote,
  onDeleteNote,
}: {
  nodes: TreeNode[];
  depth: number;
  activePath: string | null;
  expanded: Set<string>;
  onToggle: (path: string) => void;
  onSelect: (path: string) => void;
  onRenameNote: (path: string) => void;
  onDeleteNote: (path: string) => void;
}) {
  return (
    <ul className="space-y-0.5">
      {nodes.map((node) => {
        if (node.type === 'folder') {
          const isOpen = expanded.has(node.path);
          return (
            <li key={node.path}>
              <button
                type="button"
                onClick={() => onToggle(node.path)}
                style={{ paddingLeft: `${depth * 12 + 8}px` }}
                className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-sm text-fg hover:bg-hover"
              >
                {isOpen ? (
                  <ChevronDown size={14} className="shrink-0 text-muted" />
                ) : (
                  <ChevronRight size={14} className="shrink-0 text-muted" />
                )}
                <Folder size={14} className="shrink-0 text-muted" />
                <span className="truncate font-medium">{node.name}</span>
              </button>
              {isOpen && node.children.length > 0 && (
                <TreeBranch
                  nodes={node.children}
                  depth={depth + 1}
                  activePath={activePath}
                  expanded={expanded}
                  onToggle={onToggle}
                  onSelect={onSelect}
                  onRenameNote={onRenameNote}
                  onDeleteNote={onDeleteNote}
                />
              )}
            </li>
          );
        }

        const isActive = node.path === activePath;
        const isCanvas = node.path.toLowerCase().endsWith('.canvas');
        const label = isCanvas ? node.name.replace(/\.canvas$/i, '') : stripMd(node.name);
        return (
          <li key={node.path} className="group flex items-center">
            <button
              type="button"
              onClick={() => onSelect(node.path)}
              style={{ paddingLeft: `${depth * 12 + 24}px` }}
              aria-current={isActive ? 'page' : undefined}
              className={`flex min-w-0 flex-1 items-center gap-1.5 rounded-md py-1 pr-1 text-left text-sm ${
                isActive ? 'bg-hover font-medium text-accent' : 'text-fg hover:bg-hover'
              }`}
            >
              {isCanvas ? (
                <Workflow size={14} className="shrink-0 text-muted" />
              ) : (
                <FileText size={14} className="shrink-0 text-muted" />
              )}
              <span className="truncate">{label}</span>
            </button>
            {!isCanvas && (
              <div className="flex shrink-0 items-center opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                <button
                  type="button"
                  title="Renomear nota"
                  aria-label={`Renomear ${stripMd(node.name)}`}
                  onClick={() => onRenameNote(node.path)}
                  className="rounded p-1 text-muted hover:bg-hover hover:text-fg"
                >
                  <Pencil size={12} />
                </button>
                <button
                  type="button"
                  title="Mover para lixeira"
                  aria-label={`Excluir ${stripMd(node.name)}`}
                  onClick={() => onDeleteNote(node.path)}
                  className="rounded p-1 text-muted hover:bg-hover hover:text-danger"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function collectFolderPaths(nodes: TreeNode[]): string[] {
  const out: string[] = [];
  for (const node of nodes) {
    if (node.type === 'folder') {
      out.push(node.path, ...collectFolderPaths(node.children));
    }
  }
  return out;
}

export function FileTree({
  tree,
  activePath,
  onSelect,
  onOpenTodayNote,
  onCreateNote,
  onCreateCanvas,
  onCreateFolder,
  onRenameNote,
  onDeleteNote,
}: FileTreeProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const allFolders = collectFolderPaths(tree);
  const expanded = new Set(allFolders.filter((p) => !collapsed.has(p)));

  function toggleFolder(folderPath: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      return next;
    });
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-line px-3 py-2.5">
        <span className="text-xs font-semibold tracking-wider text-muted uppercase">Arquivos</span>
        <div className="flex items-center gap-1">
          {onOpenTodayNote && (
            <button
              type="button"
              title="Nota de hoje"
              aria-label="Nota de hoje"
              onClick={onOpenTodayNote}
              className="rounded p-1 text-muted hover:bg-hover hover:text-fg"
            >
              <CalendarCheck size={15} />
            </button>
          )}
          <button
            type="button"
            title="Nova nota"
            aria-label="Nova nota"
            onClick={() => onCreateNote()}
            className="rounded p-1 text-muted hover:bg-hover hover:text-fg"
          >
            <FilePlus size={15} />
          </button>
          <button
            type="button"
            title="Novo canvas"
            aria-label="Novo canvas"
            onClick={onCreateCanvas}
            className="rounded p-1 text-muted hover:bg-hover hover:text-fg"
          >
            <Workflow size={15} />
          </button>
          <button
            type="button"
            title="Nova pasta"
            aria-label="Nova pasta"
            onClick={onCreateFolder}
            className="rounded p-1 text-muted hover:bg-hover hover:text-fg"
          >
            <FolderPlus size={15} />
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-auto p-2">
        {tree.length === 0 ? (
          <p className="px-2 py-4 text-xs text-muted">Nenhuma nota ainda.</p>
        ) : (
          <TreeBranch
            nodes={tree}
            depth={0}
            activePath={activePath}
            expanded={expanded}
            onToggle={toggleFolder}
            onSelect={onSelect}
            onRenameNote={onRenameNote}
            onDeleteNote={onDeleteNote}
          />
        )}
      </div>
    </div>
  );
}
