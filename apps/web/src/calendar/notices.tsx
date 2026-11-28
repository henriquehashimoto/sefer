import { X } from 'lucide-react';
import { connectGoogle } from './hooks.tsx';

export const calendarButton =
  'inline-flex items-center gap-1.5 rounded-lg border border-line bg-bg-alt px-3 py-1.5 text-sm font-medium text-fg hover:bg-hover';

export function StaleNotice() {
  return (
    <p role="status" className="mb-2 rounded-md bg-bg-alt px-3 py-1.5 text-xs text-muted">
      Desatualizado: o Google não respondeu, mostrando a última versão carregada.
    </p>
  );
}

export function ReconnectNotice() {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-bg-alt px-4 py-2 text-sm"
    >
      <span>A conexão com o Google expirou ou foi revogada.</span>
      <button type="button" className={calendarButton} onClick={connectGoogle}>
        Reconectar
      </button>
    </div>
  );
}

export function ErrorNotice({ message, onClose }: { message: string; onClose: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2 text-sm text-danger">
      <p role="alert">{message}</p>
      <button
        type="button"
        aria-label="Fechar aviso"
        onClick={onClose}
        className="rounded-md p-1 text-muted hover:bg-hover hover:text-fg"
      >
        <X size={14} />
      </button>
    </div>
  );
}
