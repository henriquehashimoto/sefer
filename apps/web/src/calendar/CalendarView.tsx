import { CalendarDays, LogOut } from 'lucide-react';
import { disconnectGoogle } from '../api.ts';
import { CalendarBoard } from './CalendarBoard.tsx';
import {
  connectGoogle as connect,
  type OpenEventNoteHandler,
  useGoogleConnection,
} from './hooks.tsx';
import { calendarButton as button, ErrorNotice, ReconnectNotice } from './notices.tsx';

const CONNECT_ERRORS: Record<string, string> = {
  access_denied: 'A conexão com o Google foi cancelada.',
  invalid_state: 'A conexão expirou ou é inválida. Tente conectar de novo.',
  google_unavailable: 'O Google não respondeu. Tente de novo em instantes.',
  not_configured: 'O Google Agenda não está configurado no servidor.',
};

export function CalendarView({
  connectError,
  hiddenCalendars,
  onHiddenCalendarsChange,
  onOpenEventNote,
}: {
  connectError?: string | null;
  hiddenCalendars: string[];
  onHiddenCalendarsChange: (hidden: string[]) => void;
  onOpenEventNote?: OpenEventNoteHandler;
}) {
  const { status, error, setError, needsReconnect, handleGoogleError, reloadStatus } =
    useGoogleConnection(
      connectError
        ? (CONNECT_ERRORS[connectError] ?? 'Não foi possível conectar ao Google.')
        : null,
    );

  async function handleDisconnect() {
    try {
      await disconnectGoogle();
      reloadStatus();
    } catch {
      setError('Não foi possível desconectar a conta Google.');
    }
  }

  if (!status) {
    return (
      <div className="grid flex-1 place-items-center p-8 text-sm text-muted">
        {error ?? 'Carregando…'}
      </div>
    );
  }

  if (!status.connected) {
    return (
      <div className="grid flex-1 place-items-center p-8 text-center">
        <div className="max-w-sm space-y-3">
          <CalendarDays className="mx-auto text-muted" size={32} />
          <h1 className="font-reading text-3xl">Calendário</h1>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          {status.configured ? (
            <>
              <p className="text-sm text-muted">
                Conecte sua conta para ver e editar os eventos do Google Agenda.
              </p>
              <button type="button" className={button} onClick={connect}>
                Conectar Google Agenda
              </button>
            </>
          ) : (
            <p className="text-sm text-muted">
              O Google Agenda ainda não está configurado no servidor. Siga o passo a passo em{' '}
              <code>docs/google-setup.md</code>.
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-2">
        <h1 className="font-reading text-xl">Calendário</h1>
        <div className="flex items-center gap-3 text-sm text-muted">
          <span>
            Conectado como <strong className="text-fg">{status.email}</strong>
          </span>
          <button type="button" className={button} onClick={() => void handleDisconnect()}>
            <LogOut size={14} /> Desconectar
          </button>
        </div>
      </header>
      {needsReconnect && <ReconnectNotice />}
      {error && <ErrorNotice message={error} onClose={() => setError(null)} />}
      <CalendarBoard
        hiddenCalendars={hiddenCalendars}
        onHiddenCalendarsChange={onHiddenCalendarsChange}
        onGoogleError={handleGoogleError}
        onOpenEventNote={onOpenEventNote}
      />
    </div>
  );
}
