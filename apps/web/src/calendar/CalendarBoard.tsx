import type {
  DateSelectArg,
  DatesSetArg,
  EventApi,
  EventClickArg,
  EventDropArg,
  EventInput as FcEventInput,
} from '@fullcalendar/core';
import ptBrLocale from '@fullcalendar/core/locales/pt-br';
import dayGridPlugin from '@fullcalendar/daygrid';
import type { EventResizeDoneArg } from '@fullcalendar/interaction';
import interactionPlugin from '@fullcalendar/interaction';
import FullCalendar from '@fullcalendar/react';
import timeGridPlugin from '@fullcalendar/timegrid';
import { useEffect, useMemo, useState } from 'react';
import {
  ApiError,
  type Calendar,
  type CalendarEvent,
  createCalendarEvent,
  deleteCalendarEvent,
  type EventInput,
  fetchCalendarEvents,
  fetchCalendars,
  updateCalendarEvent,
} from '../api.ts';
import { draftFromEvent, draftFromSelection, type EventDraft, rangeToInput } from './draft.ts';
import { EventModal } from './EventModal.tsx';

type Range = { from: string; to: string };

export function CalendarBoard({
  hiddenCalendars,
  onHiddenCalendarsChange,
  onGoogleError,
}: {
  hiddenCalendars: string[];
  onHiddenCalendarsChange: (hidden: string[]) => void;
  onGoogleError: (err: unknown, fallback?: string) => void;
}) {
  const [calendars, setCalendars] = useState<Calendar[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [range, setRange] = useState<Range | null>(null);
  const [stale, setStale] = useState(false);
  const [draft, setDraft] = useState<EventDraft | null>(null);

  useEffect(() => {
    fetchCalendars()
      .then((res) => setCalendars(res.calendars))
      .catch((err: unknown) => onGoogleError(err));
  }, [onGoogleError]);

  useEffect(() => {
    if (!range) return;
    let cancelled = false;
    fetchCalendarEvents(range.from, range.to)
      .then((res) => {
        if (cancelled) return;
        setEvents(res.events);
        setStale(res.stale);
      })
      .catch((err: unknown) => {
        if (!cancelled) onGoogleError(err);
      });
    return () => {
      cancelled = true;
    };
  }, [range, onGoogleError]);

  const colors = useMemo(() => new Map(calendars.map((c) => [c.id, c.color])), [calendars]);
  const hidden = useMemo(() => new Set(hiddenCalendars), [hiddenCalendars]);

  const fcEvents = useMemo<FcEventInput[]>(
    () =>
      events
        .filter((e) => !hidden.has(e.calendarId))
        .map((e) => ({
          id: `${e.calendarId}|${e.id}`,
          title: e.title,
          start: e.start,
          end: e.end,
          allDay: e.allDay,
          backgroundColor: colors.get(e.calendarId),
          borderColor: colors.get(e.calendarId),
          extendedProps: { event: e },
        })),
    [events, hidden, colors],
  );

  function toggle(calendarId: string) {
    onHiddenCalendarsChange(
      hidden.has(calendarId)
        ? hiddenCalendars.filter((id) => id !== calendarId)
        : [...hiddenCalendars, calendarId],
    );
  }

  const upsert = (event: CalendarEvent) =>
    setEvents((prev) => [
      ...prev.filter((e) => !(e.id === event.id && e.calendarId === event.calendarId)),
      event,
    ]);

  /** Erro de escrita: reconexão vai para o aviso global; o resto vira mensagem para quem chamou. */
  const writeError = (err: unknown, fallback: string) => {
    if (err instanceof ApiError && err.code === 'google_reauth_required') onGoogleError(err);
    return new Error(googleErrorMessage(err, fallback));
  };

  async function handleSave(input: EventInput) {
    try {
      const saved = draft?.id
        ? await updateCalendarEvent(draft.id, input)
        : await createCalendarEvent(input);
      upsert(saved.event);
      setDraft(null);
    } catch (err) {
      throw writeError(err, 'Não foi possível salvar o evento.');
    }
  }

  async function handleDelete() {
    if (!draft?.id) return;
    const { id, calendarId } = draft;
    try {
      await deleteCalendarEvent(id, calendarId);
      setEvents((prev) => prev.filter((e) => !(e.id === id && e.calendarId === calendarId)));
      setDraft(null);
    } catch (err) {
      throw writeError(err, 'Não foi possível excluir o evento.');
    }
  }

  const sourceEvent = (fc: EventApi) => fc.extendedProps.event as CalendarEvent;

  const handleEventClick = (arg: EventClickArg) => setDraft(draftFromEvent(sourceEvent(arg.event)));

  /** Arrastar ou redimensionar: salva no Google e desfaz na grade se ele recusar. */
  async function handleMove(arg: EventDropArg | EventResizeDoneArg) {
    const original = sourceEvent(arg.event);
    const { start, end, allDay } = arg.event;
    if (!start || !end) return arg.revert();
    try {
      const { event } = await updateCalendarEvent(original.id, {
        calendarId: original.calendarId,
        title: original.title,
        description: original.description,
        allDay,
        ...rangeToInput(start, end, allDay),
      });
      upsert(event);
    } catch (err) {
      arg.revert();
      onGoogleError(err, 'Não foi possível mover o evento.');
    }
  }

  const handleSelect = (arg: DateSelectArg) => {
    arg.view.calendar.unselect();
    const target =
      calendars.find((c) => c.primary && !hidden.has(c.id)) ??
      calendars.find((c) => !hidden.has(c.id)) ??
      calendars[0];
    if (target) setDraft(draftFromSelection(arg.start, arg.end, arg.allDay, target.id));
  };

  const handleDatesSet = (arg: DatesSetArg) => {
    const next = { from: arg.start.toISOString(), to: arg.end.toISOString() };
    setRange((prev) => (prev?.from === next.from && prev.to === next.to ? prev : next));
  };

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
                  checked={!hidden.has(cal.id)}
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
        {stale && (
          <p role="status" className="mb-2 rounded-md bg-bg-alt px-3 py-1.5 text-xs text-muted">
            Desatualizado: o Google não respondeu, mostrando a última versão carregada.
          </p>
        )}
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
          events={fcEvents}
          datesSet={handleDatesSet}
          selectable
          select={handleSelect}
          editable
          forceEventDuration
          eventClick={handleEventClick}
          eventDrop={(arg) => void handleMove(arg)}
          eventResize={(arg) => void handleMove(arg)}
        />
      </div>
      {draft && (
        <EventModal
          draft={draft}
          calendars={calendars}
          onSave={handleSave}
          onDelete={draft.id ? handleDelete : undefined}
          onClose={() => setDraft(null)}
        />
      )}
    </div>
  );
}

export function googleErrorMessage(err: unknown, fallback: string) {
  if (err instanceof ApiError && err.code === 'google_unavailable') {
    return 'O Google não respondeu. Tente de novo em instantes.';
  }
  return fallback;
}
