import { randomBytes } from 'node:crypto';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';

// Google falso (OAuth + Calendar API v3) usado pelo Vitest (em processo) e pelo Playwright (via HTTP).

type GTime = { date?: string | null; dateTime?: string | null };
export type FakeEvent = {
  id: string;
  summary: string;
  description?: string;
  start: GTime;
  end: GTime;
  recurringEventId?: string;
  status?: string;
};
export type FakeCalendar = {
  id: string;
  summary: string;
  backgroundColor: string;
  primary?: boolean;
};
export type FakeMode = 'ok' | 'down' | 'revoked';

export const FAKE_EMAIL = 'eu@example.com';
export const WORK_CALENDAR = 'trabalho@group.calendar.google.com';

const pad = (n: number) => String(n).padStart(2, '0');
const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const at = (d: Date, hour: number) => {
  const x = new Date(d);
  x.setHours(hour, 0, 0, 0);
  return x.toISOString();
};

function seedEvents(nowMs: number): Map<string, FakeEvent[]> {
  const today = new Date(nowMs);
  const tomorrow = new Date(nowMs + 86_400_000);
  const weekly = [0, 7, 14].map((offset) => {
    const d = new Date(nowMs + offset * 86_400_000);
    return {
      id: `academia_${localDate(d).replaceAll('-', '')}`,
      summary: 'Academia',
      start: { dateTime: at(d, 7) },
      end: { dateTime: at(d, 8) },
      recurringEventId: 'academia',
    };
  });
  return new Map([
    [
      FAKE_EMAIL,
      [
        {
          id: 'feriado',
          summary: 'Feriado',
          start: { date: localDate(today) },
          end: { date: localDate(tomorrow) },
        },
        {
          id: 'conferencia',
          summary: 'Conferência',
          start: { date: localDate(new Date(nowMs + 3 * 86_400_000)) },
          end: { date: localDate(new Date(nowMs + 6 * 86_400_000)) },
        },
        ...weekly,
      ],
    ],
    [
      WORK_CALENDAR,
      [
        {
          id: 'reuniao',
          summary: 'Reunião de equipe',
          description: 'Pauta semanal',
          start: { dateTime: at(today, 10) },
          end: { dateTime: at(today, 11) },
        },
      ],
    ],
  ]);
}

const timeOf = (t: GTime) => Date.parse(t.dateTime ?? `${t.date}T00:00:00`);

export function createFakeGoogle({ now = Date.now } = {}) {
  const calendars: FakeCalendar[] = [
    { id: FAKE_EMAIL, summary: 'Pessoal', backgroundColor: '#4285f4', primary: true },
    { id: WORK_CALENDAR, summary: 'Trabalho', backgroundColor: '#0b8043' },
  ];
  const state = {
    mode: 'ok' as FakeMode,
    events: seedEvents(now()),
    accessTokens: new Set<string>(),
    refreshTokens: new Set<string>(),
    revoked: [] as string[],
    lastAuthParams: null as URLSearchParams | null,
    tokenRequests: 0,
  };
  const issue = () => `fake-${randomBytes(8).toString('hex')}`;

  const app = new Hono();

  app.get('/o/oauth2/v2/auth', (c) => {
    const params = new URL(c.req.url).searchParams;
    state.lastAuthParams = params;
    const back = new URL(params.get('redirect_uri') ?? '');
    back.searchParams.set('code', 'fake-code');
    back.searchParams.set('state', params.get('state') ?? '');
    return c.redirect(back.toString());
  });

  app.post('/token', async (c) => {
    state.tokenRequests++;
    if (state.mode === 'down') return c.json({ error: 'backend_error' }, 503);
    const form = new URLSearchParams(await c.req.text());
    const accessToken = issue();
    if (form.get('grant_type') === 'authorization_code') {
      if (form.get('code') !== 'fake-code') return c.json({ error: 'invalid_grant' }, 400);
      const refreshToken = issue();
      state.accessTokens.add(accessToken);
      state.refreshTokens.add(refreshToken);
      return c.json({ access_token: accessToken, refresh_token: refreshToken, expires_in: 3599 });
    }
    const refresh = form.get('refresh_token') ?? '';
    if (state.mode === 'revoked' || !state.refreshTokens.has(refresh)) {
      return c.json({ error: 'invalid_grant' }, 400);
    }
    state.accessTokens.add(accessToken);
    return c.json({ access_token: accessToken, expires_in: 3599 });
  });

  app.post('/revoke', (c) => {
    const token = new URL(c.req.url).searchParams.get('token') ?? '';
    state.revoked.push(token);
    state.refreshTokens.delete(token);
    return c.body(null, 200);
  });

  app.post('/__control', async (c) => {
    const body = (await c.req.json()) as { mode?: FakeMode; reset?: boolean };
    if (body.reset) state.events = seedEvents(now());
    if (body.mode) state.mode = body.mode;
    return c.json({ ok: true });
  });

  const api = new Hono();
  api.use('*', async (c, next) => {
    if (state.mode === 'down') return c.json({ error: { message: 'down' } }, 503);
    const token = c.req.header('authorization')?.replace(/^Bearer /, '') ?? '';
    if (state.mode === 'revoked' || !state.accessTokens.has(token)) {
      return c.json({ error: { message: 'invalid credentials' } }, 401);
    }
    await next();
  });
  api.get('/users/me/calendarList', (c) => c.json({ items: calendars }));
  api.get('/calendars/primary', (c) => c.json({ id: FAKE_EMAIL, summary: FAKE_EMAIL }));
  const eventsOf = (calendarId: string) => {
    const list = state.events.get(calendarId);
    return list ?? null;
  };
  api.get('/calendars/:cal/events', (c) => {
    const list = eventsOf(c.req.param('cal'));
    if (!list) return c.json({ error: { message: 'not found' } }, 404);
    const q = new URL(c.req.url).searchParams;
    const min = Date.parse(q.get('timeMin') ?? '');
    const max = Date.parse(q.get('timeMax') ?? '');
    const items = list.filter((e) => timeOf(e.end) > min && timeOf(e.start) < max);
    return c.json({ items });
  });
  api.get('/calendars/:cal/events/:id', (c) => {
    const event = eventsOf(c.req.param('cal'))?.find((e) => e.id === c.req.param('id'));
    if (!event) return c.json({ error: { message: 'not found' } }, 404);
    return c.json(event);
  });
  api.post('/calendars/:cal/events', async (c) => {
    const list = eventsOf(c.req.param('cal'));
    if (!list) return c.json({ error: { message: 'not found' } }, 404);
    const event = { ...((await c.req.json()) as Omit<FakeEvent, 'id'>), id: issue() };
    list.push(event);
    return c.json(event);
  });
  api.patch('/calendars/:cal/events/:id', async (c) => {
    const event = eventsOf(c.req.param('cal'))?.find((e) => e.id === c.req.param('id'));
    if (!event) return c.json({ error: { message: 'not found' } }, 404);
    const patch = (await c.req.json()) as Partial<FakeEvent>;
    for (const key of ['start', 'end'] as const) {
      const value = patch[key];
      if (value) {
        event[key] = Object.fromEntries(
          Object.entries({ ...event[key], ...value }).filter(([, v]) => v !== null),
        );
      }
    }
    if (patch.summary !== undefined) event.summary = patch.summary;
    if (patch.description !== undefined) event.description = patch.description;
    return c.json(event);
  });
  api.delete('/calendars/:cal/events/:id', (c) => {
    const list = eventsOf(c.req.param('cal'));
    const index = list?.findIndex((e) => e.id === c.req.param('id')) ?? -1;
    if (!list || index < 0) return c.json({ error: { message: 'not found' } }, 404);
    list.splice(index, 1);
    return c.body(null, 204);
  });
  app.route('/calendar/v3', api);

  return {
    app,
    state,
    calendars,
    // fetch em processo: roteia qualquer URL do base para o app Hono.
    fetch: ((input: string | URL | Request, init?: RequestInit) =>
      app.request(input instanceof Request ? input : String(input), init)) as typeof fetch,
  };
}

export type FakeGoogle = ReturnType<typeof createFakeGoogle>;

/** Sobe o Google falso por HTTP (Playwright). */
export function serveFakeGoogle(port: number) {
  const google = createFakeGoogle();
  serve({ fetch: google.app.fetch, hostname: '127.0.0.1', port });
  return google;
}
