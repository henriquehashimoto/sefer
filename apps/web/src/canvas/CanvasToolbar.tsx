import { FileText, Keyboard, Redo2, Type, Undo2 } from 'lucide-react';
import { ColorPicker } from './ColorPicker.tsx';
import type { FlowEdge, FlowNode } from './jsonCanvas.ts';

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

export function CanvasToolbar({
  selectedEdge,
  selectedNodes,
  canUndo,
  canRedo,
  help,
  onAddText,
  onPickNote,
  onPatchEdge,
  onEdgeLabelBlur,
  onColorNodes,
  onUndo,
  onRedo,
  onToggleHelp,
}: {
  selectedEdge: FlowEdge | undefined;
  selectedNodes: FlowNode[];
  canUndo: boolean;
  canRedo: boolean;
  help: boolean;
  onAddText: () => void;
  onPickNote: () => void;
  onPatchEdge: (patch: { label?: string; color?: string }) => void;
  onEdgeLabelBlur: () => void;
  onColorNodes: (color: string | undefined) => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleHelp: () => void;
}) {
  const sharedNodeColor = selectedNodes.every(
    (n) => n.data.raw.color === selectedNodes[0]?.data.raw.color,
  )
    ? selectedNodes[0]?.data.raw.color
    : undefined;

  return (
    <>
      <div className="absolute top-3 left-3 z-10 flex items-center gap-2">
        <button
          type="button"
          onClick={onAddText}
          title="Novo card de texto (T)"
          className="flex items-center gap-1.5 rounded-md border border-line bg-bg-alt px-2.5 py-1.5 text-xs text-fg hover:bg-hover"
        >
          <Type size={14} />
          Novo card de texto
        </button>
        <button
          type="button"
          onClick={onPickNote}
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
              onChange={(e) => onPatchEdge({ label: e.target.value })}
              onBlur={onEdgeLabelBlur}
              className="w-32 bg-transparent text-xs text-fg outline-none"
            />
            <ColorPicker
              value={selectedEdge.data?.raw.color}
              onChange={(color) => onPatchEdge({ color })}
            />
          </div>
        )}
        {!selectedEdge && selectedNodes.length > 0 && (
          <div className="flex items-center gap-2 rounded-md border border-line bg-bg-alt px-2 py-1">
            <ColorPicker value={sharedNodeColor} onChange={onColorNodes} />
          </div>
        )}
        <button
          type="button"
          aria-label="Desfazer"
          title="Desfazer (Ctrl+Z)"
          disabled={!canUndo}
          onClick={onUndo}
          className="rounded-md border border-line bg-bg-alt p-1.5 text-fg hover:bg-hover disabled:opacity-40"
        >
          <Undo2 size={14} />
        </button>
        <button
          type="button"
          aria-label="Refazer"
          title="Refazer (Ctrl+Shift+Z)"
          disabled={!canRedo}
          onClick={onRedo}
          className="rounded-md border border-line bg-bg-alt p-1.5 text-fg hover:bg-hover disabled:opacity-40"
        >
          <Redo2 size={14} />
        </button>
        <button
          type="button"
          aria-label="Atalhos de teclado"
          aria-expanded={help}
          title="Atalhos (?)"
          onClick={onToggleHelp}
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
    </>
  );
}
