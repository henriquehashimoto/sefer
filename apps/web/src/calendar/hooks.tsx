import type {
  CalendarOptions,
  DateSelectArg,
  DatesSetArg,
  EventApi,
  EventClickArg,
  EventDropArg,
  EventInput as FcEventInput,
} from '@fullcalendar/core';
import type { EventResizeDoneArg } from '@fullcalendar/interaction';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ApiError,
  type Calendar,
  type CalendarEvent,
  createCalendarEvent,
  deleteCalendarEvent,
  type EventInput,
  type EventNoteResponse,
  fetchCalendarEvents,
  fetchCalendars,
  fetchGoogleStatus,
  GOOGLE_CONNECT_URL,
  type GoogleStatus,
  openOrCreateEventNote,
  updateCalendarEvent,
} from '../api.ts';
import {
  draftFromEvent,
  draftFromSelection,
  draftToInput,
  type EventDraft,
  rangeToInput,
} from './draft.ts';
import { EventModal } from './EventModal.tsx';

export type GoogleErrorHandler = (err: unknown, fallback?: string) => void;

export function googleErrorMessage(err: unknown, fallback: string) {
  if (err instanceof ApiError && err.code === 'google_unavailable') {
    return 'O Google não respondeu. Tente de novo em instantes.';
  }
  return fallback;
}

export const connectGoogle = () => {
  window.location.href = GOOGLE_CONNECT_URL;
};

/** Status da conta Google e roteamento de erros: reconexão vira aviso; o resto, mensagem. */
export function useGoogleConnection(initialError: string | null = null) {
  const [status, setStatus] = useState<GoogleStatus | null>(null);
  const [error, setError] = useState<string | null>(initialError);
  const [needsReconnect, setNeedsReconnect] = useState(false);

  const reloadStatus = useCallback(() => {
    fetchGoogleStatus()
      .then(setStatus)
      .catch(() => setError('Não foi possível consultar a conexão com o Google.'));
  }, []);

  useEffect(reloadStatus, [reloadStatus]);

  const handleGoogleError = useCallback<GoogleErrorHandler>(
    (err, fallback = 'Não foi possível carregar o Google Agenda.') => {
      if (err instanceof ApiError && err.code === 'google_reauth_required') setNeedsReconnect(true);
      else setError(googleErrorMessage(err, fallback));
    },
    [],
  );

  return { status, error, setError, needsReconnect, handleGoogleError, reloadStatus };
}

type Range = { from: string; to: string };

/**
 * Agendas e eventos da janela visível de um FullCalendar, com criação, edição, movimento
 * (desfeito se o Google recusar) e exclusão pelo modal de evento.
 */
export type OpenEventNoteHandler = (result: EventNoteResponse) => Promise<void> | void;

export function useEditableCalendar({
  hiddenCalendars,
  onGoogleError,
  onOpenEventNote,
}: {
  hiddenCalendars: string[];
  onGoogleError: GoogleErrorHandler;
  onOpenEventNote?: OpenEventNoteHandler;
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
          classNames: e.notePath ? ['sefer-event-has-note'] : [],
          extendedProps: { event: e },
        })),
    [events, hidden, colors],
  );

  const upsert = (event: CalendarEvent) =>
    setEvents((prev) => [
      ...prev.filter((e) => !(e.id === event.id && e.calendarId === event.calendarId)),
      event,
    ]);

  /** Erro de escrita: reconexão vai para o aviso global; o resto vira mensagem para o modal. */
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

  async function handleOpenNote() {
    if (!draft?.id || !onOpenEventNote) return;
    const existing = events.find((e) => e.id === draft.id && e.calendarId === draft.calendarId);
    const targetEvent: CalendarEvent = existing ?? {
      id: draft.id,
      recurring: Boolean(draft.recurring),
      notePath: draft.notePath ?? null,
      ...draftToInput(draft),
    };
    try {
      const result = await openOrCreateEventNote(targetEvent);
      setEvents((prev) =>
        prev.map((e) =>
          e.id === targetEvent.id && e.calendarId === targetEvent.calendarId
            ? { ...e, notePath: result.path }
            : e,
        ),
      );
      setDraft(null);
      await onOpenEventNote(result);
    } catch (err) {
      throw writeError(err, 'Não foi possível abrir a nota do evento.');
    }
  }

  const sourceEvent = (fc: EventApi) => fc.extendedProps.event as CalendarEvent;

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

  /** Props do FullCalendar: eventos da janela visível + criação, edição, movimento e exclusão. */
  const editProps = {
    events: fcEvents,
    datesSet: handleDatesSet,
    selectable: true,
    select: handleSelect,
    editable: true,
    forceEventDuration: true,
    eventClick: (arg: EventClickArg) => setDraft(draftFromEvent(sourceEvent(arg.event))),
    eventDrop: (arg: EventDropArg) => void handleMove(arg),
    eventResize: (arg: EventResizeDoneArg) => void handleMove(arg),
  } satisfies CalendarOptions;

  const modal = draft && (
    <EventModal
      draft={draft}
      calendars={calendars}
      onSave={handleSave}
      onDelete={draft.id ? handleDelete : undefined}
      onOpenNote={draft.id && onOpenEventNote ? handleOpenNote : undefined}
      onClose={() => setDraft(null)}
    />
  );

  return { calendars, stale, editProps, modal };
}
