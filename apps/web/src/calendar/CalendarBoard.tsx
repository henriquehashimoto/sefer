import ptBrLocale from '@fullcalendar/core/locales/pt-br';
import dayGridPlugin from '@fullcalendar/daygrid';
import interactionPlugin from '@fullcalendar/interaction';
import FullCalendar from '@fullcalendar/react';
import timeGridPlugin from '@fullcalendar/timegrid';
import { type GoogleErrorHandler, useEditableCalendar } from './hooks.tsx';

export function StaleNotice() {
  return (
    <p role="status" className="mb-2 rounded-md bg-bg-alt px-3 py-1.5 text-xs text-muted">
      Desatualizado: o Google não respondeu, mostrando a última versão carregada.
    </p>
  );
}

export function CalendarBoard({
  hiddenCalendars,
  onHiddenCalendarsChange,
  onGoogleError,
}: {
  hiddenCalendars: string[];
  onHiddenCalendarsChange: (hidden: string[]) => void;
  onGoogleError: GoogleErrorHandler;
}) {
  const { calendars, stale, editProps, modal } = useEditableCalendar({
    hiddenCalendars,
    onGoogleError,
  });

  function toggle(calendarId: string) {
    onHiddenCalendarsChange(
      hiddenCalendars.includes(calendarId)
        ? hiddenCalendars.filter((id) => id !== calendarId)
        : [...hiddenCalendars, calendarId],
    );
  }

  return (
    <div className="flex min-h-0 flex-1">
      <aside className="hidden w-56 shrink-0 border-r border-line p-3 md:block">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Agendas</h2>
        <ul className="space-y-1" aria-label="Agendas">
          {calendars.map((cal) => (
            <li key={cal.id}>
              <label className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-hover">
                <input
                  type="checkbox"
                  checked={!hiddenCalendars.includes(cal.id)}
                  onChange={() => toggle(cal.id)}
                  style={{ accentColor: cal.color }}
                />
                <span className="truncate">{cal.name}</span>
              </label>
            </li>
          ))}
        </ul>
      </aside>
      <div className="sefer-calendar min-h-0 flex-1 overflow-auto p-3" data-testid="calendar">
        {stale && <StaleNotice />}
        <FullCalendar
          plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
          locale={ptBrLocale}
          initialView="dayGridMonth"
          headerToolbar={{
            left: 'prev,today,next',
            center: 'title',
            right: 'dayGridMonth,timeGridWeek,timeGridDay',
          }}
          height="100%"
          nowIndicator
          {...editProps}
        />
      </div>
      {modal}
    </div>
  );
}
