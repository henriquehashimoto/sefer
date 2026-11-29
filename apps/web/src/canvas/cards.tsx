import { Handle, type NodeProps, NodeResizer, Position, useReactFlow } from '@xyflow/react';
import { useState } from 'react';
import type { FlowNode } from './jsonCanvas.ts';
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

const CARD = 'h-full w-full overflow-auto rounded-lg border border-line bg-bg-alt p-2';

export function TextCard({ id, data, selected }: NodeProps<FlowNode>) {
  const { updateNodeData } = useReactFlow();
  const [editing, setEditing] = useState(false);
  const text = data.raw.text ?? '';

  return (
    <div className={CARD}>
      <NodeResizer isVisible={selected} minWidth={120} minHeight={60} />
      <Handles />
      {editing ? (
        <textarea
          // biome-ignore lint/a11y/noAutofocus: o foco entra ao dar duplo clique para editar
          autoFocus
          aria-label="Editar texto do card"
          defaultValue={text}
          onBlur={(e) => {
            updateNodeData(id, { raw: { ...data.raw, text: e.target.value } });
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
  const { raw } = data;
  return (
    <div className={CARD}>
      <NodeResizer isVisible={selected} minWidth={120} minHeight={60} />
      <Handles />
      <p className="text-xs text-muted">{raw.type}</p>
      <p className="text-sm break-words text-fg">
        {String(raw.label ?? raw.url ?? raw.file ?? '')}
      </p>
    </div>
  );
}
