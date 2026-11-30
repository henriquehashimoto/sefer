import { parseFrontmatter } from '@sefer/markdown';
import { Handle, type NodeProps, NodeResizer, Position, useReactFlow } from '@xyflow/react';
import { type CSSProperties, createContext, useContext, useEffect, useState } from 'react';
import { fetchNote } from '../api.ts';
import { type CanvasNodeRaw, colorOf, type FlowNode } from './jsonCanvas.ts';
import { MiniMarkdown } from './MiniMarkdown.tsx';

// Todos os encaixes são 'source' + ConnectionMode.Loose: dá para ligar de qualquer lado a qualquer lado.
function Handles() {
  return (
    <>
      <Handle id="top" type="source" position={Position.Top} />
      <Handle id="right" type="source" position={Position.Right} />
      <Handle id="bottom" type="source" position={Position.Bottom} />
      <Handle id="left" type="source" position={Position.Left} />
    </>
  );
}

export const OpenNoteContext = createContext<(path: string) => void>(() => {});
// Guarda o estado atual no histórico de desfazer, antes de uma mudança feita dentro do card.
export const RecordContext = createContext<() => void>(() => {});

const CARD = 'h-full w-full overflow-auto rounded-lg border border-line bg-bg-alt p-2';

// Card colorido: borda na cor e fundo translúcido sobre o fundo do tema (claro ou escuro).
function cardStyle(raw: CanvasNodeRaw): CSSProperties | undefined {
  const color = colorOf(raw.color);
  return color
    ? { borderColor: color, background: `color-mix(in srgb, ${color} 14%, var(--color-bg-alt))` }
    : undefined;
}

export function TextCard({ id, data, selected }: NodeProps<FlowNode>) {
  const { updateNodeData } = useReactFlow();
  const record = useContext(RecordContext);
  const [editing, setEditing] = useState(Boolean(data.editing));
  const text = data.raw.text ?? '';

  return (
    <div className={CARD} style={cardStyle(data.raw)}>
      <NodeResizer isVisible={selected} minWidth={120} minHeight={60} onResizeStart={record} />
      <Handles />
      {editing ? (
        <textarea
          // biome-ignore lint/a11y/noAutofocus: o foco entra ao dar duplo clique para editar
          autoFocus
          aria-label="Editar texto do card"
          defaultValue={text}
          onKeyDown={(e) => {
            if (e.key === 'Escape') e.currentTarget.blur();
          }}
          onBlur={(e) => {
            if (e.target.value !== text) record();
            updateNodeData(id, { raw: { ...data.raw, text: e.target.value }, editing: false });
            setEditing(false);
          }}
          className="nodrag nowheel h-full w-full resize-none bg-transparent text-sm text-fg outline-none"
        />
      ) : (
        <button
          type="button"
          aria-label="Card de texto"
          onDoubleClick={() => setEditing(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              setEditing(true);
            }
          }}
          className="h-full w-full text-left"
        >
          {text ? (
            <MiniMarkdown text={text} />
          ) : (
            <span className="text-sm text-faint">Duplo clique para editar</span>
          )}
        </button>
      )}
    </div>
  );
}

// Tipos que o Sefer ainda não edita (grupo, link, arquivo): aparecem e se movem, sem perder dados.
export function OtherCard({ data, selected }: NodeProps<FlowNode>) {
  const record = useContext(RecordContext);
  const { raw } = data;
  return (
    <div className={CARD} style={cardStyle(data.raw)}>
      <NodeResizer isVisible={selected} minWidth={120} minHeight={60} onResizeStart={record} />
      <Handles />
      <p className="text-xs text-muted">{raw.type}</p>
      <p className="text-sm break-words text-fg">
        {String(raw.label ?? raw.url ?? raw.file ?? '')}
      </p>
    </div>
  );
}

type NotePreview = { title: string; excerpt: string } | 'missing' | null;

function previewOf(path: string, content: string): { title: string; excerpt: string } {
  const body = parseFrontmatter(content).body;
  const heading = /^#\s+(.+)$/m.exec(body);
  const rest = body
    .replace(/^#\s+.+$/m, '')
    .replace(/\s+/g, ' ')
    .trim();
  const fallback = (path.split('/').pop() ?? path).replace(/\.md$/i, '');
  return { title: heading?.[1]?.trim() ?? fallback, excerpt: rest.slice(0, 220) };
}

export function NoteCard({ data, selected }: NodeProps<FlowNode>) {
  const openNote = useContext(OpenNoteContext);
  const record = useContext(RecordContext);
  const file = String(data.raw.file ?? '');
  const [preview, setPreview] = useState<NotePreview>(null);

  useEffect(() => {
    setPreview(null);
    fetchNote(file)
      .then((note) => setPreview(previewOf(file, note.content)))
      .catch(() => setPreview('missing'));
  }, [file]);

  const title = preview && preview !== 'missing' ? preview.title : file;
  return (
    <div className={CARD} style={cardStyle(data.raw)}>
      <NodeResizer isVisible={selected} minWidth={120} minHeight={60} onResizeStart={record} />
      <Handles />
      {preview === 'missing' ? (
        <p className="text-sm text-danger">Nota não encontrada</p>
      ) : (
        <button
          type="button"
          aria-label={`Abrir nota ${title}`}
          onDoubleClick={() => openNote(file)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') openNote(file);
          }}
          className="h-full w-full text-left"
        >
          <span className="block text-sm font-semibold text-fg">{preview ? title : '…'}</span>
          {preview && (
            <span className="mt-1 block text-xs break-words text-muted">{preview.excerpt}</span>
          )}
        </button>
      )}
      {preview === 'missing' && <p className="mt-1 text-xs break-all text-muted">{file}</p>}
    </div>
  );
}
