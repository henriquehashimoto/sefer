import type { Context, Hono } from 'hono';
import { z } from 'zod';
import {
  type GoogleClient,
  GoogleNotConfiguredError,
  GoogleNotConnectedError,
  GoogleReauthError,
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

const WindowQuery = z
  .object({ from: z.iso.datetime({ offset: true }), to: z.iso.datetime({ offset: true }) })
  .refine((w) => Date.parse(w.to) > Date.parse(w.from));

const DateTime = z.iso.datetime({ offset: true });
const EventBody = z
  .object({
    calendarId: z.string().min(1).max(300),
    title: z.string().trim().min(1).max(1024),
    description: z.string().max(8192).default(''),
    allDay: z.boolean(),
    start: z.string(),
    end: z.string(),
  })
  .refine((e) =>
    e.allDay
      ? z.iso.date().safeParse(e.start).success &&
        z.iso.date().safeParse(e.end).success &&
        e.end > e.start
      : DateTime.safeParse(e.start).success &&
        DateTime.safeParse(e.end).success &&
        Date.parse(e.end) > Date.parse(e.start),
  );
type EventBody = z.infer<typeof EventBody>;

// No PATCH, o campo do outro formato vai como null para o Google apagá-lo (dia inteiro ↔ horário).
const gTime = (allDay: boolean, value: string, clearOther: boolean) =>
  allDay
    ? { date: value, ...(clearOther ? { dateTime: null } : {}) }
    : { dateTime: value, ...(clearOther ? { date: null } : {}) };

const toGoogleEvent = (e: EventBody, clearOther = false) => ({
  summary: e.title,
  description: e.description,
  start: gTime(e.allDay, e.start, clearOther),
  end: gTime(e.allDay, e.end, clearOther),
});

const enc = encodeURIComponent;
const CACHED_WINDOWS = 20;

export type Calendar = { id: string; name: string; color: string; primary: boolean };

const toCalendar = (c: GCalendar): Calendar => ({
  id: c.id,
  name: c.summaryOverride ?? c.summary,
  color: c.backgroundColor ?? '#4285f4',
  primary: Boolean(c.primary),
});

function handleGoogleError(c: Context, err: unknown) {
  if (err instanceof GoogleNotConfiguredError)
    return c.json({ error: 'google_not_configured' }, 503);
  if (err instanceof GoogleNotConnectedError) return c.json({ error: 'google_not_connected' }, 409);
  if (err instanceof GoogleReauthError) return c.json({ error: 'google_reauth_required' }, 403);
  if (err instanceof GoogleUnavailableError) return c.json({ error: 'google_unavailable' }, 503);
  if (err instanceof GoogleRequestError) {
    return c.json({ error: 'google_error', status: err.status, message: err.message }, 502);
  }
  throw err;
}

export function registerCalendarRoutes(app: Hono, google: GoogleClient) {
  // Últimas respostas do Google, servidas como "desatualizadas" quando ele não responde.
  let cachedCalendars: Calendar[] | null = null;
  const cachedEvents = new Map<string, CalendarEvent[]>();
  const clearCache = () => {
    cachedCalendars = null;
    cachedEvents.clear();
  };

  app.get('/api/google/status', (c) => c.json(google.status()));

  app.get('/api/google/connect', (c) => {
    try {
      return c.redirect(google.authUrl());
    } catch (err) {
      return handleGoogleError(c, err);
    }
  });

  app.get('/api/google/callback', async (c) => {
    const back = (error?: string) =>
      c.redirect(error ? `/?view=calendar&google_error=${error}` : '/?view=calendar');
    const { code, state, error } = c.req.query();
    if (error) return back('access_denied');
    if (!code || !state) return back('invalid_state');
    try {
      if (!(await google.connect(code, state))) return back('invalid_state');
      clearCache();
      return back();
    } catch (err) {
      if (err instanceof GoogleNotConfiguredError) return back('not_configured');
      return back(err instanceof GoogleUnavailableError ? 'google_unavailable' : 'connect_failed');
    }
  });

  app.post('/api/google/disconnect', async (c) => {
    await google.disconnect();
    clearCache();
    return c.json({ ok: true });
  });

  const listCalendars = async () => {
    const res = await google.api<{ items: GCalendar[] }>('/users/me/calendarList');
    cachedCalendars = res.items.map(toCalendar);
    return cachedCalendars;
  };

  app.get('/api/calendar/calendars', async (c) => {
    try {
      return c.json({ calendars: await listCalendars(), stale: false });
    } catch (err) {
      if (err instanceof GoogleUnavailableError && cachedCalendars) {
        return c.json({ calendars: cachedCalendars, stale: true });
      }
      return handleGoogleError(c, err);
    }
  });

  app.post('/api/calendar/events', async (c) => {
    const body = EventBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'invalid_request' }, 400);
    try {
      const created = await google.api<GEvent>(`/calendars/${enc(body.data.calendarId)}/events`, {
        method: 'POST',
        body: JSON.stringify(toGoogleEvent(body.data)),
      });
      return c.json({ event: toEvent(body.data.calendarId, created) });
    } catch (err) {
      return handleGoogleError(c, err);
    }
  });

  app.patch('/api/calendar/events/:id', async (c) => {
    const body = EventBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'invalid_request' }, 400);
    const { calendarId } = body.data;
    try {
      // Com singleEvents, o id de uma ocorrência recorrente afeta só aquela ocorrência.
      const updated = await google.api<GEvent>(
        `/calendars/${enc(calendarId)}/events/${enc(c.req.param('id'))}`,
        { method: 'PATCH', body: JSON.stringify(toGoogleEvent(body.data, true)) },
      );
      return c.json({ event: toEvent(calendarId, updated) });
    } catch (err) {
      return handleGoogleError(c, err);
    }
  });

  app.delete('/api/calendar/events/:id', async (c) => {
    const calendarId = c.req.query('calendarId');
    if (!calendarId) return c.json({ error: 'invalid_request' }, 400);
    try {
      await google.api(`/calendars/${enc(calendarId)}/events/${enc(c.req.param('id'))}`, {
        method: 'DELETE',
      });
      return c.json({ ok: true });
    } catch (err) {
      return handleGoogleError(c, err);
    }
  });

  app.get('/api/calendar/events', async (c) => {
    const window = WindowQuery.safeParse(c.req.query());
    if (!window.success) return c.json({ error: 'invalid_request' }, 400);
    const { from, to } = window.data;
    try {
      const calendars = await listCalendars();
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
      const key = `${from}|${to}`;
      cachedEvents.delete(key);
      cachedEvents.set(key, events);
      if (cachedEvents.size > CACHED_WINDOWS) {
        cachedEvents.delete(cachedEvents.keys().next().value ?? '');
      }
      return c.json({ events, stale: false });
    } catch (err) {
      const cached = cachedEvents.get(`${from}|${to}`);
      if (err instanceof GoogleUnavailableError && cached) {
        return c.json({ events: cached, stale: true });
      }
      return handleGoogleError(c, err);
    }
  });
}
