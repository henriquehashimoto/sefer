import { expect, test } from 'vitest';
import { FAKE_EMAIL, WORK_CALENDAR } from './fake-google.ts';
import { googleClient } from './google-helpers.ts';

// Janela de uma semana ao redor do "agora" do Google falso (27/11/2026 12:00 UTC).
const WEEK = '/api/calendar/events?from=2026-11-24T00:00:00Z&to=2026-12-01T00:00:00Z';

test('lista as agendas da conta com nome e cor', async () => {
  const { json, connect } = await googleClient();
  await connect();
  expect((await json('/api/calendar/calendars')).body).toEqual({
    calendars: [
      { id: FAKE_EMAIL, name: 'Pessoal', color: '#4285f4', primary: true },
      { id: WORK_CALENDAR, name: 'Trabalho', color: '#0b8043', primary: false },
    ],
    stale: false,
  });
});

test('lista os eventos de todas as agendas na janela pedida', async () => {
  const { json, connect, google } = await googleClient();
  await connect();
  const res = await json(WEEK);
  expect(res.status).toBe(200);
  expect(res.body.stale).toBe(false);

  const events = res.body.events as Array<Record<string, unknown>>;
  expect(events.map((e) => e.title).sort()).toEqual([
    'Academia',
    'Conferência',
    'Feriado',
    'Reunião de equipe',
  ]);

  const meeting = google.state.events.get(WORK_CALENDAR)?.[0];
  expect(events.find((e) => e.title === 'Reunião de equipe')).toEqual({
    id: 'reuniao',
    calendarId: WORK_CALENDAR,
    title: 'Reunião de equipe',
    description: 'Pauta semanal',
    allDay: false,
    start: meeting?.start.dateTime,
    end: meeting?.end.dateTime,
    recurring: false,
    notePath: null,
  });
  const holiday = google.state.events.get(FAKE_EMAIL)?.find((e) => e.id === 'feriado');
  expect(events.find((e) => e.title === 'Feriado')).toMatchObject({
    allDay: true,
    start: holiday?.start.date,
    end: holiday?.end.date,
    description: '',
  });
  expect(events.find((e) => e.title === 'Academia')).toMatchObject({ recurring: true });
  const conference = google.state.events.get(FAKE_EMAIL)?.find((e) => e.id === 'conferencia');
  expect(events.find((e) => e.title === 'Conferência')).toMatchObject({
    allDay: true,
    start: conference?.start.date,
    end: conference?.end.date,
  });
});

test('a janela muda os eventos retornados (ocorrências da recorrência)', async () => {
  const { json, connect } = await googleClient();
  await connect();
  const month = await json(
    '/api/calendar/events?from=2026-11-20T00:00:00Z&to=2026-12-20T00:00:00Z',
  );
  const titles = (month.body.events as Array<{ title: string }>).map((e) => e.title);
  expect(titles.filter((t) => t === 'Academia')).toHaveLength(3);
});

test('valida a janela e exige conta conectada', async () => {
  const { json, connect } = await googleClient();
  expect((await json(WEEK)).body).toEqual({ error: 'google_not_connected' });
  await connect();
  expect((await json('/api/calendar/events?from=ontem&to=hoje')).status).toBe(400);
  expect(
    (await json('/api/calendar/events?from=2026-12-01T00:00:00Z&to=2026-11-01T00:00:00Z')).status,
  ).toBe(400);
});

test('guarda as agendas ocultas nas configurações do vault', async () => {
  const { json } = await googleClient();
  const saved = await json('/api/settings', {
    method: 'PUT',
    body: JSON.stringify({ hiddenCalendars: [WORK_CALENDAR] }),
  });
  expect(saved.status).toBe(200);
  expect((await json('/api/settings')).body.settings).toMatchObject({
    hiddenCalendars: [WORK_CALENDAR],
  });
});

test('com o Google fora do ar, devolve a última janela consultada marcada como desatualizada', async () => {
  const { json, connect, google } = await googleClient();
  await connect();
  const fresh = await json(WEEK);
  await json('/api/calendar/calendars');

  google.state.mode = 'down';
  const cached = await json(WEEK);
  expect(cached.status).toBe(200);
  expect(cached.body).toEqual({ events: fresh.body.events, stale: true });
  expect((await json('/api/calendar/calendars')).body).toMatchObject({ stale: true });

  const other = await json(
    '/api/calendar/events?from=2027-01-01T00:00:00Z&to=2027-01-08T00:00:00Z',
  );
  expect(other).toEqual({ status: 503, body: { error: 'google_unavailable' } });

  google.state.mode = 'ok';
  expect((await json(WEEK)).body.stale).toBe(false);
});

test('com o refresh token revogado, pede reconexão e volta a funcionar ao reconectar', async () => {
  const { json, connect, google, clock } = await googleClient();
  await connect();
  google.state.mode = 'revoked';
  clock.advance(2 * 60 * 60_000);

  expect(await json(WEEK)).toEqual({ status: 403, body: { error: 'google_reauth_required' } });
  expect((await json('/api/google/status')).body).toMatchObject({ connected: true });

  google.state.mode = 'ok';
  await connect();
  expect((await json(WEEK)).status).toBe(200);
});

const post = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) });

test('cria evento com horário e de dia inteiro na agenda escolhida', async () => {
  const { json, connect, google } = await googleClient();
  await connect();

  const timed = await json(
    '/api/calendar/events',
    post({
      calendarId: WORK_CALENDAR,
      title: 'Planejamento',
      description: 'Q1',
      allDay: false,
      start: '2026-11-30T14:00:00-03:00',
      end: '2026-11-30T15:30:00-03:00',
    }),
  );
  expect(timed.status).toBe(200);
  expect(timed.body.event).toMatchObject({
    calendarId: WORK_CALENDAR,
    title: 'Planejamento',
    description: 'Q1',
    allDay: false,
    start: '2026-11-30T14:00:00-03:00',
    end: '2026-11-30T15:30:00-03:00',
    recurring: false,
  });
  expect(google.state.events.get(WORK_CALENDAR)?.at(-1)).toMatchObject({
    summary: 'Planejamento',
    start: { dateTime: '2026-11-30T14:00:00-03:00' },
  });

  const allDay = await json(
    '/api/calendar/events',
    post({
      calendarId: FAKE_EMAIL,
      title: 'Viagem',
      allDay: true,
      start: '2026-12-01',
      end: '2026-12-03',
    }),
  );
  expect(allDay.body.event).toMatchObject({ allDay: true, start: '2026-12-01', end: '2026-12-03' });
  expect(google.state.events.get(FAKE_EMAIL)?.at(-1)).toMatchObject({
    start: { date: '2026-12-01' },
    end: { date: '2026-12-03' },
  });

  const week = await json('/api/calendar/events?from=2026-11-29T00:00:00Z&to=2026-12-06T00:00:00Z');
  const titles = (week.body.events as Array<{ title: string }>).map((e) => e.title);
  expect(titles).toEqual(expect.arrayContaining(['Planejamento', 'Viagem']));
});

test('recusa evento sem título, com fim antes do início ou com datas inválidas', async () => {
  const { json, connect, google } = await googleClient();
  await connect();
  const base = {
    calendarId: FAKE_EMAIL,
    title: 'X',
    allDay: false,
    start: '2026-11-30T14:00:00-03:00',
    end: '2026-11-30T15:00:00-03:00',
  };
  const before = google.state.events.get(FAKE_EMAIL)?.length;
  for (const bad of [
    { ...base, title: '   ' },
    { ...base, end: '2026-11-30T13:00:00-03:00' },
    { ...base, end: base.start },
    { ...base, allDay: true },
    { ...base, allDay: true, start: '2026-12-02', end: '2026-12-01' },
    { ...base, start: 'amanhã' },
  ]) {
    expect((await json('/api/calendar/events', post(bad))).status).toBe(400);
  }
  expect(google.state.events.get(FAKE_EMAIL)?.length).toBe(before);
});

test('falha de escrita com o Google fora do ar devolve erro claro', async () => {
  const { json, connect, google } = await googleClient();
  await connect();
  google.state.mode = 'down';
  const res = await json(
    '/api/calendar/events',
    post({
      calendarId: FAKE_EMAIL,
      title: 'Offline',
      allDay: true,
      start: '2026-12-01',
      end: '2026-12-02',
    }),
  );
  expect(res).toEqual({ status: 503, body: { error: 'google_unavailable' } });
});

const patch = (body: unknown) => ({ method: 'PATCH', body: JSON.stringify(body) });

test('edita título, descrição e horário de um evento', async () => {
  const { json, connect, google } = await googleClient();
  await connect();
  const res = await json(
    '/api/calendar/events/reuniao',
    patch({
      calendarId: WORK_CALENDAR,
      title: 'Reunião de equipe (remarcada)',
      description: 'Nova pauta',
      allDay: false,
      start: '2026-11-28T09:00:00-03:00',
      end: '2026-11-28T10:30:00-03:00',
    }),
  );
  expect(res.status).toBe(200);
  expect(res.body.event).toMatchObject({
    id: 'reuniao',
    title: 'Reunião de equipe (remarcada)',
    description: 'Nova pauta',
    start: '2026-11-28T09:00:00-03:00',
    end: '2026-11-28T10:30:00-03:00',
  });
  expect(google.state.events.get(WORK_CALENDAR)?.[0]).toMatchObject({
    summary: 'Reunião de equipe (remarcada)',
    start: { dateTime: '2026-11-28T09:00:00-03:00' },
  });
});

test('converte evento com horário em dia inteiro', async () => {
  const { json, connect, google } = await googleClient();
  await connect();
  const res = await json(
    '/api/calendar/events/reuniao',
    patch({
      calendarId: WORK_CALENDAR,
      title: 'Reunião de equipe',
      allDay: true,
      start: '2026-11-28',
      end: '2026-11-29',
    }),
  );
  expect(res.body.event).toMatchObject({ allDay: true, start: '2026-11-28', end: '2026-11-29' });
  expect(google.state.events.get(WORK_CALENDAR)?.[0]?.start).toEqual({ date: '2026-11-28' });
});

test('editar uma ocorrência recorrente muda só aquela ocorrência', async () => {
  const { json, connect, google } = await googleClient();
  await connect();
  const instances = () =>
    google.state.events.get(FAKE_EMAIL)?.filter((e) => e.recurringEventId === 'academia') ?? [];
  const [first, ...others] = instances();
  const before = structuredClone(others);
  const res = await json(
    `/api/calendar/events/${first?.id}`,
    patch({
      calendarId: FAKE_EMAIL,
      title: 'Academia (cedo)',
      allDay: false,
      start: '2026-11-27T06:00:00Z',
      end: '2026-11-27T07:00:00Z',
    }),
  );
  expect(res.body.event).toMatchObject({ title: 'Academia (cedo)', recurring: true });
  expect(instances().slice(1)).toEqual(before);
});

test('valida a edição e repassa a recusa do Google', async () => {
  const { json, connect } = await googleClient();
  await connect();
  const body = {
    calendarId: WORK_CALENDAR,
    title: 'X',
    allDay: false,
    start: '2026-11-28T09:00:00-03:00',
    end: '2026-11-28T08:00:00-03:00',
  };
  expect((await json('/api/calendar/events/reuniao', patch(body))).status).toBe(400);
  const missing = await json(
    '/api/calendar/events/nao-existe',
    patch({ ...body, end: '2026-11-28T10:00:00-03:00' }),
  );
  expect(missing).toMatchObject({ status: 502, body: { error: 'google_error', status: 404 } });
});

test('exclui um evento e, na recorrência, só a ocorrência escolhida', async () => {
  const { json, connect, google } = await googleClient();
  await connect();
  const del = (id: string, calendarId: string) =>
    json(`/api/calendar/events/${id}?calendarId=${encodeURIComponent(calendarId)}`, {
      method: 'DELETE',
    });

  expect(await del('reuniao', WORK_CALENDAR)).toEqual({ status: 200, body: { ok: true } });
  expect(google.state.events.get(WORK_CALENDAR)).toEqual([]);

  const academia = () =>
    google.state.events.get(FAKE_EMAIL)?.filter((e) => e.recurringEventId === 'academia') ?? [];
  const [first, ...rest] = academia();
  expect((await del(first?.id ?? '', FAKE_EMAIL)).status).toBe(200);
  expect(academia()).toEqual(rest);

  expect((await json('/api/calendar/events/feriado', { method: 'DELETE' })).status).toBe(400);
  expect(await del('nao-existe', FAKE_EMAIL)).toMatchObject({ status: 502 });

  google.state.mode = 'down';
  expect(await del('feriado', FAKE_EMAIL)).toEqual({
    status: 503,
    body: { error: 'google_unavailable' },
  });
  google.state.mode = 'ok';
  expect(google.state.events.get(FAKE_EMAIL)?.some((e) => e.id === 'feriado')).toBe(true);
});
