import { expect, test } from 'vitest';
import { createCalendarService } from '../src/calendar/service.ts';
import { loadConfig } from '../src/config.ts';
import { openDb } from '../src/db.ts';
import {
  createGoogleClient,
  GoogleRequestError,
  GoogleUnavailableError,
} from '../src/google/service.ts';
import { createFakeGoogle, FAKE_EMAIL, WORK_CALENDAR } from './fake-google.ts';
import { GOOGLE_ENV } from './google-helpers.ts';

async function setupService() {
  const nowMs = Date.UTC(2026, 10, 27, 12, 0, 0);
  const google = createFakeGoogle({ now: () => nowMs });
  const db = openDb(':memory:');
  const config = loadConfig({ ...GOOGLE_ENV, VAULT_DIR: '/tmp', DATA_DIR: '/tmp' });
  const client = createGoogleClient({ db, config, fetch: google.fetch, now: () => nowMs });
  const authUrl = new URL(client.authUrl());
  const state = authUrl.searchParams.get('state') ?? '';
  await client.connect('fake-code', state);
  const service = createCalendarService(client);
  return { google, service };
}

test('getEvent busca um evento individual no Google e repassa 404 se não existir', async () => {
  const { service } = await setupService();

  const event = await service.getEvent(WORK_CALENDAR, 'reuniao');
  expect(event).toMatchObject({
    id: 'reuniao',
    calendarId: WORK_CALENDAR,
    title: 'Reunião de equipe',
    description: 'Pauta semanal',
    allDay: false,
    recurring: false,
  });

  await expect(service.getEvent(WORK_CALENDAR, 'nao-existe')).rejects.toBeInstanceOf(
    GoogleRequestError,
  );
});

test('getEvent trata evento cancelado do Google como 404 sem falhar em start/end ausentes', async () => {
  const { google, service } = await setupService();
  google.state.events.get(WORK_CALENDAR)?.push({
    id: 'cancelado',
    summary: '',
    status: 'cancelled',
    start: undefined as unknown as { date?: string },
    end: undefined as unknown as { date?: string },
  });

  await expect(service.getEvent(WORK_CALENDAR, 'cancelado')).rejects.toMatchObject({
    status: 404,
    message: 'event_cancelled',
  });
});

test('getEvent recorre ao cache em memória quando o Google está fora do ar e falha se não estiver em cache', async () => {
  const { google, service } = await setupService();

  google.state.mode = 'down';
  await expect(service.getEvent(WORK_CALENDAR, 'reuniao')).rejects.toBeInstanceOf(
    GoogleUnavailableError,
  );

  google.state.mode = 'ok';
  await service.listEvents('2026-11-24T00:00:00Z', '2026-12-01T00:00:00Z');

  google.state.mode = 'down';
  const cached = await service.getEvent(WORK_CALENDAR, 'reuniao');
  expect(cached).toMatchObject({
    id: 'reuniao',
    calendarId: WORK_CALENDAR,
    title: 'Reunião de equipe',
  });

  // Limpar o cache remove o fallback.
  service.clearCache();
  await expect(service.getEvent(WORK_CALENDAR, 'reuniao')).rejects.toBeInstanceOf(
    GoogleUnavailableError,
  );
});

test('listCalendars e listEvents servem cache desatualizado quando o Google falha', async () => {
  const { google, service } = await setupService();

  const freshCals = await service.listCalendars();
  expect(freshCals.stale).toBe(false);
  expect(freshCals.calendars.map((c) => c.id)).toEqual([FAKE_EMAIL, WORK_CALENDAR]);

  const freshEvents = await service.listEvents('2026-11-24T00:00:00Z', '2026-12-01T00:00:00Z');
  expect(freshEvents.stale).toBe(false);
  expect(freshEvents.events.length).toBeGreaterThan(0);

  google.state.mode = 'down';
  expect(await service.listCalendars()).toEqual({ calendars: freshCals.calendars, stale: true });
  expect(await service.listEvents('2026-11-24T00:00:00Z', '2026-12-01T00:00:00Z')).toEqual({
    events: freshEvents.events,
    stale: true,
  });
});
