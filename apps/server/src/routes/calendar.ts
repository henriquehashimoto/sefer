import type { Context, Hono } from 'hono';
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
      return back((await google.connect(code, state)) ? undefined : 'invalid_state');
    } catch (err) {
      if (err instanceof GoogleNotConfiguredError) return back('not_configured');
      return back(err instanceof GoogleUnavailableError ? 'google_unavailable' : 'connect_failed');
    }
  });

  app.post('/api/google/disconnect', async (c) => {
    await google.disconnect();
    return c.json({ ok: true });
  });

  app.get('/api/calendar/calendars', async (c) => {
    try {
      const res = await google.api<{ items: GCalendar[] }>('/users/me/calendarList');
      return c.json({ calendars: res.items.map(toCalendar) });
    } catch (err) {
      return handleGoogleError(c, err);
    }
  });
}
