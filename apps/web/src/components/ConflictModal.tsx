import { AlertTriangle } from 'lucide-react';

export type ConflictState = {
  path: string;
  localContent: string;
  diskContent: string;
  diskHash: string;
};

export function ConflictModal({
  conflict,
  onKeepLocal,
  onUseDisk,
}: {
  conflict: ConflictState;
  onKeepLocal: () => void;
  onUseDisk: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Conflito ao salvar nota"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-line bg-bg-alt shadow-2xl">
        <div className="flex items-center gap-2 border-b border-line px-5 py-3.5">
          <AlertTriangle size={18} className="text-danger" />
          <div>
            <h2 className="text-base font-semibold text-fg">Conflito em {conflict.path}</h2>
            <p className="text-xs text-muted">
              Esta nota foi alterada no disco desde que você a abriu. Escolha qual versão manter.
            </p>
          </div>
        </div>
        <div className="grid flex-1 gap-4 overflow-auto p-5 md:grid-cols-2">
          <section className="flex flex-col">
            <h3 className="mb-1.5 text-xs font-semibold tracking-wider text-muted uppercase">
              Sua versão (editor)
            </h3>
            <pre className="flex-1 overflow-auto rounded-lg border border-line bg-bg p-3 font-mono text-xs whitespace-pre-wrap text-fg">
              {conflict.localContent}
            </pre>
          </section>
          <section className="flex flex-col">
            <h3 className="mb-1.5 text-xs font-semibold tracking-wider text-muted uppercase">
              Versão atual no disco
            </h3>
            <pre className="flex-1 overflow-auto rounded-lg border border-line bg-bg p-3 font-mono text-xs whitespace-pre-wrap text-fg">
              {conflict.diskContent}
            </pre>
          </section>
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
          <button
            type="button"
            onClick={onUseDisk}
            className="rounded-md border border-line bg-bg px-4 py-1.5 text-sm text-fg hover:bg-hover"
          >
            Usar versão do disco
          </button>
          <button
            type="button"
            onClick={onKeepLocal}
            className="rounded-md bg-accent px-4 py-1.5 text-sm font-medium text-bg"
          >
            Manter minha versão
          </button>
        </div>
      </div>
    </div>
  );
}
