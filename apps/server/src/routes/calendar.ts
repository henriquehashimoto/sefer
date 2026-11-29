import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { type Calendar, type CalendarEvent, createCalendarService } from '../calendar/service.ts';
import {
  type GoogleClient,
  GoogleNotConfiguredError,
  GoogleNotConnectedError,
  GoogleReauthError,
  GoogleRequestError,
  GoogleUnavailableError,
} from '../google/service.ts';

export type { Calendar, CalendarEvent };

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
  const calendar = createCalendarService(google);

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
      calendar.clearCache();
      return back();
    } catch (err) {
      if (err instanceof GoogleNotConfiguredError) return back('not_configured');
      return back(err instanceof GoogleUnavailableError ? 'google_unavailable' : 'connect_failed');
    }
  });

  app.post('/api/google/disconnect', async (c) => {
    await google.disconnect();
    calendar.clearCache();
    return c.json({ ok: true });
  });

  app.get('/api/calendar/calendars', async (c) => {
    try {
      return c.json(await calendar.listCalendars());
    } catch (err) {
      return handleGoogleError(c, err);
    }
  });

  app.post('/api/calendar/events', async (c) => {
    const body = EventBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'invalid_request' }, 400);
    try {
      return c.json({ event: await calendar.createEvent(body.data) });
    } catch (err) {
      return handleGoogleError(c, err);
    }
  });

  app.patch('/api/calendar/events/:id', async (c) => {
    const body = EventBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'invalid_request' }, 400);
    try {
      return c.json({ event: await calendar.updateEvent(c.req.param('id'), body.data) });
    } catch (err) {
      return handleGoogleError(c, err);
    }
  });

  app.delete('/api/calendar/events/:id', async (c) => {
    const calendarId = c.req.query('calendarId');
    if (!calendarId) return c.json({ error: 'invalid_request' }, 400);
    try {
      await calendar.deleteEvent(calendarId, c.req.param('id'));
      return c.json({ ok: true });
    } catch (err) {
      return handleGoogleError(c, err);
    }
  });

  app.get('/api/calendar/events', async (c) => {
    const window = WindowQuery.safeParse(c.req.query());
    if (!window.success) return c.json({ error: 'invalid_request' }, 400);
    try {
      return c.json(await calendar.listEvents(window.data.from, window.data.to));
    } catch (err) {
      return handleGoogleError(c, err);
    }
  });
}
