import type { DatesSetArg } from '@fullcalendar/core';
import ptBrLocale from '@fullcalendar/core/locales/pt-br';
import interactionPlugin from '@fullcalendar/interaction';
import FullCalendar from '@fullcalendar/react';
import timeGridPlugin from '@fullcalendar/timegrid';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  type GoogleErrorHandler,
  type OpenEventNoteHandler,
  useEditableCalendar,
  useGoogleConnection,
} from './hooks.tsx';
import { calendarButton, ErrorNotice, ReconnectNotice, StaleNotice } from './notices.tsx';

const pad = (n: number) => String(n).padStart(2, '0');
const inputDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayLabel = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});
const navButton = 'rounded-md p-1 text-muted hover:bg-hover hover:text-fg';

/** Agenda de um dia no painel direito. */
export function DayAgenda({
  hiddenCalendars,
  selectedDate = null,
  selectedDateSeq = 0,
  onOpenCalendar,
  onOpenEventNote,
}: {
  hiddenCalendars: string[];
  selectedDate?: string | null;
  selectedDateSeq?: number;
  onOpenCalendar: () => void;
  onOpenEventNote?: OpenEventNoteHandler;
}) {
  const { status, error, setError, needsReconnect, handleGoogleError } = useGoogleConnection();

  if (!status) return <p className="p-3 text-xs text-muted">{error ?? 'Carregando…'}</p>;
  if (!status.connected) {
    return (
      <div className="space-y-2 p-3 text-xs text-muted">
        <p>
          {status.configured
            ? 'Conecte o Google Agenda para ver os eventos do dia.'
            : 'O Google Agenda ainda não está configurado no servidor.'}
        </p>
        <button type="button" className={calendarButton} onClick={onOpenCalendar}>
          Abrir Calendário
        </button>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {needsReconnect && <ReconnectNotice />}
      {error && <ErrorNotice message={error} onClose={() => setError(null)} />}
      <DayGrid
        hiddenCalendars={hiddenCalendars}
        selectedDate={selectedDate}
        selectedDateSeq={selectedDateSeq}
        onGoogleError={handleGoogleError}
        onOpenEventNote={onOpenEventNote}
      />
    </div>
  );
}

function DayGrid({
  hiddenCalendars,
  selectedDate,
  selectedDateSeq,
  onGoogleError,
  onOpenEventNote,
}: {
  hiddenCalendars: string[];
  selectedDate: string | null;
  selectedDateSeq: number;
  onGoogleError: GoogleErrorHandler;
  onOpenEventNote?: OpenEventNoteHandler;
}) {
  const calendarRef = useRef<FullCalendar>(null);
  const [day, setDay] = useState(() =>
    selectedDate ? new Date(`${selectedDate}T00:00:00`) : new Date(),
  );
  const { stale, editProps, modal } = useEditableCalendar({
    hiddenCalendars,
    onGoogleError,
    onOpenEventNote,
  });
  const api = () => calendarRef.current?.getApi();

  // biome-ignore lint/correctness/useExhaustiveDependencies: selectedDateSeq força sincronização ao clicar no mesmo dia novamente
  useEffect(() => {
    if (!selectedDate) return;
    calendarRef.current?.getApi().gotoDate(selectedDate);
  }, [selectedDate, selectedDateSeq]);

  const handleDatesSet = (arg: DatesSetArg) => {
    editProps.datesSet(arg);
    setDay(arg.start);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="day-agenda">
      <div className="flex items-center gap-1 border-b border-line px-2 py-1.5">
        <button
          type="button"
          aria-label="Dia anterior"
          className={navButton}
          onClick={() => api()?.prev()}
        >
          <ChevronLeft size={16} />
        </button>
        <button
          type="button"
          className="rounded-md px-2 py-0.5 text-xs font-medium text-fg hover:bg-hover"
          onClick={() => api()?.today()}
        >
          Hoje
        </button>
        <button
          type="button"
          aria-label="Próximo dia"
          className={navButton}
          onClick={() => api()?.next()}
        >
          <ChevronRight size={16} />
        </button>
        {/* O rótulo mostra a data em pt-BR; o input transparente por cima abre o seletor nativo. */}
        <label className="relative ml-1 min-w-0 flex-1 cursor-pointer truncate rounded-md px-1 text-sm font-semibold text-fg hover:bg-hover">
          {dayLabel.format(day)}
          <input
            type="date"
            aria-label="Escolher dia"
            className="absolute inset-0 cursor-pointer opacity-0"
            value={inputDate(day)}
            onClick={(e) => e.currentTarget.showPicker?.()}
            onChange={(e) => {
              if (e.target.value) api()?.gotoDate(e.target.value);
            }}
          />
        </label>
      </div>
      {stale && (
        <div className="px-2 pt-2">
          <StaleNotice />
        </div>
      )}
      <div className="sefer-calendar min-h-0 flex-1 overflow-hidden p-2">
        <FullCalendar
          ref={calendarRef}
          plugins={[timeGridPlugin, interactionPlugin]}
          locale={ptBrLocale}
          initialView="timeGridDay"
          initialDate={day}
          headerToolbar={false}
          dayHeaders={false}
          height="100%"
          nowIndicator
          scrollTime="07:00:00"
          {...editProps}
          datesSet={handleDatesSet}
        />
      </div>
      {modal}
    </div>
  );
}
