import { CalendarDays, LogOut, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  ApiError,
  disconnectGoogle,
  fetchGoogleStatus,
  GOOGLE_CONNECT_URL,
  type GoogleStatus,
} from '../api.ts';
import { CalendarBoard, googleErrorMessage } from './CalendarBoard.tsx';

const CONNECT_ERRORS: Record<string, string> = {
  access_denied: 'A conexão com o Google foi cancelada.',
  invalid_state: 'A conexão expirou ou é inválida. Tente conectar de novo.',
  google_unavailable: 'O Google não respondeu. Tente de novo em instantes.',
  not_configured: 'O Google Agenda não está configurado no servidor.',
};

const button =
  'inline-flex items-center gap-1.5 rounded-lg border border-line bg-bg-alt px-3 py-1.5 text-sm font-medium text-fg hover:bg-hover';

export function CalendarView({
  connectError,
  hiddenCalendars,
  onHiddenCalendarsChange,
}: {
  connectError?: string | null;
  hiddenCalendars: string[];
  onHiddenCalendarsChange: (hidden: string[]) => void;
}) {
  const [status, setStatus] = useState<GoogleStatus | null>(null);
  const [error, setError] = useState<string | null>(
    connectError ? (CONNECT_ERRORS[connectError] ?? 'Não foi possível conectar ao Google.') : null,
  );

  const loadStatus = useCallback(() => {
    fetchGoogleStatus()
      .then(setStatus)
      .catch(() => setError('Não foi possível consultar a conexão com o Google.'));
  }, []);

  useEffect(loadStatus, [loadStatus]);

  const [needsReconnect, setNeedsReconnect] = useState(false);
  const handleGoogleError = useCallback(
    (err: unknown, fallback = 'Não foi possível carregar o Google Agenda.') => {
      if (err instanceof ApiError && err.code === 'google_reauth_required') setNeedsReconnect(true);
      else setError(googleErrorMessage(err, fallback));
    },
    [],
  );

  async function handleDisconnect() {
    try {
      await disconnectGoogle();
      loadStatus();
    } catch {
      setError('Não foi possível desconectar a conta Google.');
    }
  }

  const connect = () => {
    window.location.href = GOOGLE_CONNECT_URL;
  };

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
      {needsReconnect && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 border-b border-line bg-bg-alt px-4 py-2 text-sm"
        >
          <span>A conexão com o Google expirou ou foi revogada.</span>
          <button type="button" className={button} onClick={connect}>
            Reconectar
          </button>
        </div>
      )}
      {error && (
        <div className="flex items-center justify-between gap-3 px-4 py-2 text-sm text-danger">
          <p role="alert">{error}</p>
          <button
            type="button"
            aria-label="Fechar aviso"
            onClick={() => setError(null)}
            className="rounded-md p-1 text-muted hover:bg-hover hover:text-fg"
          >
            <X size={14} />
          </button>
        </div>
      )}
      <CalendarBoard
        hiddenCalendars={hiddenCalendars}
        onHiddenCalendarsChange={onHiddenCalendarsChange}
        onGoogleError={handleGoogleError}
      />
    </div>
  );
}
