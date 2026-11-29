import {
  type GoogleClient,
  GoogleRequestError,
  GoogleUnavailableError,
} from '../google/service.ts';

type GCalendar = {
  id: string;
  summary: string;
  summaryOverride?: string;
  backgroundColor?: string;
  primary?: boolean;
};

type GTime = { date?: string; dateTime?: string };
type GEvent = {
  id: string;
  summary?: string;
  description?: string;
  start: GTime;
  end: GTime;
  recurringEventId?: string;
  status?: string;
};

export type Calendar = {
  id: string;
  name: string;
  color: string;
  primary: boolean;
};

export type CalendarEvent = {
  id: string;
  calendarId: string;
  title: string;
  description: string;
  allDay: boolean;
  start: string;
  end: string;
  recurring: boolean;
};

export type CalendarEventInput = Omit<CalendarEvent, 'id' | 'recurring'>;

const enc = encodeURIComponent;
const CACHED_WINDOWS = 20;

const toCalendar = (c: GCalendar): Calendar => ({
  id: c.id,
  name: c.summaryOverride ?? c.summary,
  color: c.backgroundColor ?? '#4285f4',
  primary: Boolean(c.primary),
});

const toEvent = (calendarId: string, e: GEvent): CalendarEvent => ({
  id: e.id,
  calendarId,
  title: e.summary ?? '(sem título)',
  description: e.description ?? '',
  allDay: Boolean(e.start.date),
  start: e.start.date ?? e.start.dateTime ?? '',
  end: e.end.date ?? e.end.dateTime ?? '',
  recurring: Boolean(e.recurringEventId),
});

// No PATCH, o campo do outro formato vai como null para o Google apagá-lo (dia inteiro ↔ horário).
const gTime = (allDay: boolean, value: string, clearOther: boolean) =>
  allDay
    ? { date: value, ...(clearOther ? { dateTime: null } : {}) }
    : { dateTime: value, ...(clearOther ? { date: null } : {}) };

const toGoogleEvent = (e: CalendarEventInput, clearOther = false) => ({
  summary: e.title,
  description: e.description,
  start: gTime(e.allDay, e.start, clearOther),
  end: gTime(e.allDay, e.end, clearOther),
});

export type CalendarService = ReturnType<typeof createCalendarService>;

type CachedWindow = {
  fromMs: number;
  toMs: number;
  events: CalendarEvent[];
};

export function createCalendarService(google: GoogleClient) {
  // Últimas respostas do Google, servidas como "desatualizadas" quando ele não responde.
  let cachedCalendars: Calendar[] | null = null;
  const cachedEvents = new Map<string, CachedWindow>();

  const clearCache = () => {
    cachedCalendars = null;
    cachedEvents.clear();
  };

  const fetchCalendars = async () => {
    const res = await google.api<{ items: GCalendar[] }>('/users/me/calendarList');
    cachedCalendars = res.items.map(toCalendar);
    return cachedCalendars;
  };

  const findCachedEvent = (calendarId: string, eventId: string): CalendarEvent | null => {
    const windows = [...cachedEvents.values()];
    for (let i = windows.length - 1; i >= 0; i--) {
      const found = windows[i]?.events.find((e) => e.calendarId === calendarId && e.id === eventId);
      if (found) return found;
    }
    return null;
  };

  const getCachedEvents = (from: string, to: string): CalendarEvent[] | null => {
    const exact = cachedEvents.get(`${from}|${to}`);
    if (exact) return exact.events;
    const reqFrom = Date.parse(from);
    const reqTo = Date.parse(to);
    const windows = [...cachedEvents.values()];
    for (let i = windows.length - 1; i >= 0; i--) {
      const win = windows[i];
      if (win && win.fromMs <= reqFrom && win.toMs >= reqTo) {
        return win.events;
      }
    }
    return null;
  };

  return {
    clearCache,
    getCachedEvents,

    async listCalendars(): Promise<{ calendars: Calendar[]; stale: boolean }> {
      try {
        return { calendars: await fetchCalendars(), stale: false };
      } catch (err) {
        if (err instanceof GoogleUnavailableError && cachedCalendars) {
          return { calendars: cachedCalendars, stale: true };
        }
        throw err;
      }
    },

    async listEvents(
      from: string,
      to: string,
    ): Promise<{ events: CalendarEvent[]; stale: boolean }> {
      const key = `${from}|${to}`;
      try {
        const calendars = await fetchCalendars();
        const perCalendar = await Promise.all(
          calendars.map(async (cal) => {
            // shortcut: ignora nextPageToken (até 2500 eventos por agenda na janela); paginar se faltar.
            const params = new URLSearchParams({
              timeMin: from,
              timeMax: to,
              singleEvents: 'true',
              maxResults: '2500',
            });
            const res = await google.api<{ items: GEvent[] }>(
              `/calendars/${enc(cal.id)}/events?${params}`,
            );
            return res.items.filter((e) => e.status !== 'cancelled').map((e) => toEvent(cal.id, e));
          }),
        );
        const events = perCalendar.flat();
        cachedEvents.delete(key);
        cachedEvents.set(key, { fromMs: Date.parse(from), toMs: Date.parse(to), events });
        if (cachedEvents.size > CACHED_WINDOWS) {
          const oldest = cachedEvents.keys().next().value;
          if (oldest !== undefined) cachedEvents.delete(oldest);
        }
        return { events, stale: false };
      } catch (err) {
        const cached = cachedEvents.get(key);
        if (err instanceof GoogleUnavailableError && cached) {
          return { events: cached.events, stale: true };
        }
        throw err;
      }
    },

    async getEvent(calendarId: string, eventId: string): Promise<CalendarEvent> {
      try {
        const event = await google.api<GEvent>(
          `/calendars/${enc(calendarId)}/events/${enc(eventId)}`,
        );
        if (event.status === 'cancelled') {
          throw new GoogleRequestError(404, 'event_cancelled');
        }
        return toEvent(calendarId, event);
      } catch (err) {
        if (err instanceof GoogleUnavailableError) {
          const cached = findCachedEvent(calendarId, eventId);
          if (cached) return cached;
        }
        throw err;
      }
    },

    async createEvent(input: CalendarEventInput): Promise<CalendarEvent> {
      const created = await google.api<GEvent>(`/calendars/${enc(input.calendarId)}/events`, {
        method: 'POST',
        body: JSON.stringify(toGoogleEvent(input)),
      });
      return toEvent(input.calendarId, created);
    },

    async updateEvent(id: string, input: CalendarEventInput): Promise<CalendarEvent> {
      // Com singleEvents, o id de uma ocorrência recorrente afeta só aquela ocorrência.
      const updated = await google.api<GEvent>(
        `/calendars/${enc(input.calendarId)}/events/${enc(id)}`,
        { method: 'PATCH', body: JSON.stringify(toGoogleEvent(input, true)) },
      );
      return toEvent(input.calendarId, updated);
    },

    async deleteEvent(calendarId: string, id: string): Promise<void> {
      await google.api(`/calendars/${enc(calendarId)}/events/${enc(id)}`, {
        method: 'DELETE',
      });
    },
  };
}
