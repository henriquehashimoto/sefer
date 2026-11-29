import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { openOrCreateDailyNote, parseIsoDate } from '../calendar/daily.ts';
import { openOrCreateEventNote } from '../calendar/event-note.ts';
import { type CalendarEvent, createCalendarService } from '../calendar/service.ts';
import {
  type GoogleClient,
  GoogleNotConfiguredError,
  GoogleNotConnectedError,
  GoogleReauthError,
  GoogleRequestError,
  GoogleUnavailableError,
} from '../google/service.ts';
import type { Indexer } from '../index/indexer.ts';
import { PayloadTooLargeError } from '../settings/service.ts';
import { InvalidPathError } from '../vault/paths.ts';

const WindowQuery = z
  .object({ from: z.iso.datetime({ offset: true }), to: z.iso.datetime({ offset: true }) })
  .refine((w) => Date.parse(w.to) > Date.parse(w.from));

const DateTime = z.iso.datetime({ offset: true });

function hasValidEventRange(
  allDay: boolean,
  start: string,
  end: string,
  allowZeroDuration = false,
): boolean {
  if (allDay) {
    return (
      z.iso.date().safeParse(start).success && z.iso.date().safeParse(end).success && end > start
    );
  }
  if (!DateTime.safeParse(start).success || !DateTime.safeParse(end).success) return false;
  const diff = Date.parse(end) - Date.parse(start);
  return allowZeroDuration ? diff >= 0 : diff > 0;
}

const EventFields = {
  title: z.string().max(1024),
  description: z.string().max(8192).default(''),
  allDay: z.boolean(),
  start: z.string(),
  end: z.string(),
};

const EventBody = z
  .object({
    calendarId: z.string().min(1).max(300),
    ...EventFields,
    title: z.string().trim().min(1).max(1024),
  })
  .refine((e) => hasValidEventRange(e.allDay, e.start, e.end));

const EventNoteMetadata = z
  .object(EventFields)
  .refine((e) => hasValidEventRange(e.allDay, e.start, e.end, true));

const EventNoteBody = z.object({
  calendarId: z.string().trim().min(1).max(300),
  timeZone: z.string().trim().min(1).max(100).optional(),
  title: EventFields.title.optional(),
  description: z.string().max(8192).optional(),
  allDay: EventFields.allDay.optional(),
  start: EventFields.start.optional(),
  end: EventFields.end.optional(),
});

const DailyNoteBody = z.object({
  timeZone: z.string().trim().min(1).max(100).optional(),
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

export function registerCalendarRoutes(
  app: Hono,
  google: GoogleClient,
  vaultDir: string,
  indexer: Indexer,
) {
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
      const event = await calendar.createEvent(body.data);
      return c.json({
        event: { ...event, notePath: indexer.findNoteByEvent(event.id, event.calendarId) },
      });
    } catch (err) {
      return handleGoogleError(c, err);
    }
  });

  app.patch('/api/calendar/events/:id', async (c) => {
    const body = EventBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'invalid_request' }, 400);
    try {
      const event = await calendar.updateEvent(c.req.param('id'), body.data);
      return c.json({
        event: { ...event, notePath: indexer.findNoteByEvent(event.id, event.calendarId) },
      });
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
      const result = await calendar.listEvents(window.data.from, window.data.to);
      const noteMap = indexer.getEventNoteMap();
      return c.json({
        events: result.events.map((event) => ({
          ...event,
          notePath: noteMap.get(event.id) ?? null,
        })),
        stale: result.stale,
      });
    } catch (err) {
      return handleGoogleError(c, err);
    }
  });

  app.post('/api/calendar/events/:id/note', async (c) => {
    const eventId = c.req.param('id').trim();
    const parsed = EventNoteBody.safeParse(await c.req.json().catch(() => null));
    if (!eventId || !parsed.success) return c.json({ error: 'invalid_request' }, 400);
    const { calendarId, timeZone, title, description, allDay, start, end } = parsed.data;

    const hasInlineMetadata = [title, description, allDay, start, end].some((v) => v !== undefined);
    let inlineEvent: CalendarEvent | null = null;
    if (hasInlineMetadata) {
      const meta = EventNoteMetadata.safeParse({ title, description, allDay, start, end });
      if (!meta.success) return c.json({ error: 'invalid_request' }, 400);
      inlineEvent = {
        id: eventId,
        calendarId,
        title: meta.data.title,
        description: meta.data.description,
        allDay: meta.data.allDay,
        start: meta.data.start,
        end: meta.data.end,
        recurring: false,
      };
    }

    try {
      const result = await openOrCreateEventNote({
        vaultDir,
        indexer,
        eventId,
        calendarId,
        timeZone,
        loadEvent: async () => inlineEvent ?? calendar.getEvent(calendarId, eventId),
      });
      return c.json(result, result.created ? 201 : 200);
    } catch (err) {
      return handleGoogleError(c, err);
    }
  });

  app.post('/api/daily/:date', async (c) => {
    const date = parseIsoDate(c.req.param('date'));
    if (!date) return c.json({ error: 'invalid_request' }, 400);

    const rawText = await c.req.text();
    let parsedBody: { timeZone?: string } = {};
    if (rawText.trim()) {
      let jsonBody: unknown;
      try {
        jsonBody = JSON.parse(rawText);
      } catch {
        return c.json({ error: 'invalid_request' }, 400);
      }
      const parsed = DailyNoteBody.safeParse(jsonBody);
      if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
      parsedBody = parsed.data;
    }

    try {
      const result = await openOrCreateDailyNote({
        vaultDir,
        indexer,
        calendar,
        date,
        timeZone: parsedBody.timeZone,
      });
      return c.json(result, result.created ? 201 : 200);
    } catch (err) {
      if (err instanceof PayloadTooLargeError) {
        return c.json({ error: 'payload_too_large', message: err.message }, 413);
      }
      if (err instanceof InvalidPathError) {
        return c.json({ error: 'invalid_path', message: err.message }, 400);
      }
      throw err;
    }
  });
}
