import { unlinkSync } from 'node:fs';
import path from 'node:path';
import { parseNote } from '@sefer/markdown';
import { expect, test } from 'vitest';
import {
  buildEventNotePath,
  renderEventNote,
  resolveTimeZone,
} from '../src/calendar/event-note.ts';
import type { CalendarEvent } from '../src/calendar/service.ts';
import { FAKE_EMAIL, WORK_CALENDAR } from './fake-google.ts';
import { googleClient } from './google-helpers.ts';

const timedEvent: CalendarEvent = {
  id: 'reuniao',
  calendarId: 'trabalho@group.calendar.google.com',
  title: 'Reunião de equipe',
  description: 'Pauta semanal',
  allDay: false,
  start: '2026-11-28T13:00:00Z',
  end: '2026-11-28T14:00:00Z',
  recurring: false,
};

const allDayEvent: CalendarEvent = {
  id: 'feriado',
  calendarId: 'eu@example.com',
  title: 'Feriado nacional',
  description: '',
  allDay: true,
  start: '2026-11-28',
  end: '2026-11-29',
  recurring: false,
};

test('renderEventNote gera frontmatter válido, horário no fuso informado e wikilink para a daily note', () => {
  const md = renderEventNote(timedEvent, 'America/Sao_Paulo');
  expect(md).toBe(
    [
      '---',
      'event: reuniao',
      'calendar: trabalho@group.calendar.google.com',
      'date: 2026-11-28',
      '---',
      '',
      '# Reunião de equipe',
      '',
      '- **Data:** [[Daily/2026-11-28|2026-11-28]] · 10:00–11:00',
      '- **Descrição:** Pauta semanal',
      '',
      '## Notas',
      '',
      '',
    ].join('\n'),
  );

  const parsed = parseNote('Eventos/2026-11-28 - Reunião de equipe.md', md);
  expect(parsed.frontmatter).toEqual({
    event: 'reuniao',
    calendar: 'trabalho@group.calendar.google.com',
    date: '2026-11-28',
  });
  expect(parsed.links.map((l) => l.target)).toEqual(['Daily/2026-11-28']);
});

test('renderEventNote formata evento de dia inteiro sem descrição e escapa frontmatter especial', () => {
  const md = renderEventNote(
    { ...allDayEvent, id: 'evt:"especial" #1', calendarId: '@true' },
    'America/Sao_Paulo',
  );
  expect(md).toContain('- **Data:** [[Daily/2026-11-28|2026-11-28]] · Dia inteiro');
  expect(md).not.toContain('**Descrição:**');
  expect(md).toContain('event: \'evt:"especial" #1\'');
  expect(md).toContain("calendar: '@true'");

  const parsed = parseNote('Eventos/2026-11-28 - Feriado nacional.md', md);
  expect(parsed.frontmatter).toEqual({
    event: 'evt:"especial" #1',
    calendar: '@true',
    date: '2026-11-28',
  });

  expect(resolveTimeZone(undefined)).toBe('America/Sao_Paulo');
  expect(resolveTimeZone('Fuso/Invalido')).toBe('America/Sao_Paulo');
  expect(resolveTimeZone('UTC')).toBe('UTC');
});

test('buildEventNotePath sanitiza caracteres inválidos e resolve colisões com sufixo numérico', () => {
  const dirty: CalendarEvent = {
    ...timedEvent,
    title: '  1:1 / Revisão? "Q4" *Final*  ',
  };
  expect(buildEventNotePath(dirty, 'America/Sao_Paulo', () => false)).toBe(
    'Eventos/2026-11-28 - 1-1 - Revisão- -Q4- -Final.md',
  );

  const existing = new Set([
    'Eventos/2026-11-28 - Reunião de equipe.md',
    'Eventos/2026-11-28 - Reunião de equipe (2).md',
  ]);
  expect(buildEventNotePath(timedEvent, 'America/Sao_Paulo', (p) => existing.has(p))).toBe(
    'Eventos/2026-11-28 - Reunião de equipe (3).md',
  );

  // Evento que cruza meia-noite UTC usa a data local do fuso informado.
  const lateBrazil: CalendarEvent = {
    ...timedEvent,
    start: '2026-11-29T01:30:00Z', // 22:30 do dia 28 em America/Sao_Paulo
    end: '2026-11-29T02:30:00Z',
  };
  expect(buildEventNotePath(lateBrazil, 'America/Sao_Paulo', () => false)).toBe(
    'Eventos/2026-11-28 - Reunião de equipe.md',
  );
});

const postJson = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) });
const WEEK = '/api/calendar/events?from=2026-11-24T00:00:00Z&to=2026-12-01T00:00:00Z';

test('POST /api/calendar/events/:id/note cria nota buscando do Google, reabre sem duplicar e funciona offline depois', async () => {
  const { json, connect, google } = await googleClient();
  await connect();

  // Busca automática na Google API quando o body envia apenas calendarId + timeZone.
  const created = await json(
    '/api/calendar/events/reuniao/note',
    postJson({ calendarId: WORK_CALENDAR, timeZone: 'America/Sao_Paulo' }),
  );
  expect(created.status).toBe(201);
  expect(created.body.created).toBe(true);
  const notePath = created.body.path as string;
  expect(notePath).toMatch(/^Eventos\/\d{4}-\d{2}-\d{2} - Reunião de equipe\.md$/);
  const note = created.body.note as { path: string; content: string; hash: string };
  expect(note.path).toBe(notePath);
  expect(note.content).toContain('event: reuniao');
  expect(note.content).toContain(`calendar: ${WORK_CALENDAR}`);
  expect(note.content).toContain('Pauta semanal');

  // Edita a nota criada.
  const edited = `${note.content}Decisão importante\n`;
  const putRes = await json(`/api/note?path=${encodeURIComponent(notePath)}`, {
    method: 'PUT',
    body: JSON.stringify({ content: edited, baseHash: note.hash }),
  });
  expect(putRes.status).toBe(200);

  // Com o Google fora do ar, reabrir a mesma nota retorna 200 e preserva edições.
  google.state.mode = 'down';
  const reopened = await json(
    '/api/calendar/events/reuniao/note',
    postJson({ calendarId: WORK_CALENDAR }),
  );
  expect(reopened.status).toBe(200);
  expect(reopened.body.created).toBe(false);
  expect(reopened.body.path).toBe(notePath);
  expect((reopened.body.note as { content: string }).content).toBe(edited);

  // Mesmo com a conta Google desconectada, a nota existente continua abrindo normalmente.
  await json('/api/google/disconnect', { method: 'POST' });
  const reopenedDisconnected = await json(
    '/api/calendar/events/reuniao/note',
    postJson({ calendarId: WORK_CALENDAR }),
  );
  expect(reopenedDisconnected.status).toBe(200);
  expect(reopenedDisconnected.body.created).toBe(false);
  expect(reopenedDisconnected.body.path).toBe(notePath);

  // Valida tipos inválidos no body mesmo ao tentar reabrir nota existente.
  const badReopen = await json(
    '/api/calendar/events/reuniao/note',
    postJson({ calendarId: WORK_CALENDAR, allDay: 'sim' }),
  );
  expect(badReopen.status).toBe(400);

  // Reconecta e cria nota de dia inteiro enviando apenas { calendarId } (usa fuso padrão).
  google.state.mode = 'ok';
  await connect();
  const holiday = await json(
    '/api/calendar/events/feriado/note',
    postJson({ calendarId: FAKE_EMAIL }),
  );
  expect(holiday.status).toBe(201);
  expect((holiday.body.note as { content: string }).content).toContain('· Dia inteiro');
});

test('POST /api/calendar/events/:id/note evita duplicatas concorrentes, usa cache offline e recupera índice defasado', async () => {
  const { json, connect, google, vaultDir } = await googleClient();
  await connect();

  // Popula o cache de janela, derruba o Google e dispara duas criações simultâneas sem metadados no body.
  await json(WEEK);
  google.state.mode = 'down';
  const [r1, r2] = await Promise.all([
    json('/api/calendar/events/reuniao/note', postJson({ calendarId: WORK_CALENDAR })),
    json('/api/calendar/events/reuniao/note', postJson({ calendarId: WORK_CALENDAR })),
  ]);
  expect([r1.status, r2.status].sort()).toEqual([200, 201]);
  expect(r1.body.path).toBe(r2.body.path);
  expect([r1.body.created, r2.body.created].sort()).toEqual([false, true]);

  // Se o arquivo .md sumir externamente antes do watcher atualizar o índice, a rota recria a nota.
  const notePath = r1.body.path as string;
  unlinkSync(path.join(vaultDir, notePath));
  const recreated = await json(
    '/api/calendar/events/reuniao/note',
    postJson({ calendarId: WORK_CALENDAR }),
  );
  expect(recreated.status).toBe(201);
  expect(recreated.body.created).toBe(true);
  expect(recreated.body.path).toBe(notePath);
});

test('POST /api/calendar/events/:id/note funciona offline com metadados no body, resolve colisão e valida entrada', async () => {
  const { json, connect, google } = await googleClient();
  await connect();
  google.state.mode = 'down';

  const meta = {
    calendarId: WORK_CALENDAR,
    timeZone: 'America/Sao_Paulo',
    title: 'Sync: Produto / Design?',
    description: '',
    allDay: false,
    start: '2026-11-28T13:00:00Z',
    end: '2026-11-28T14:00:00Z',
  };

  const first = await json('/api/calendar/events/ev-a/note', postJson(meta));
  expect(first.status).toBe(201);
  expect(first.body.path).toBe('Eventos/2026-11-28 - Sync- Produto - Design.md');

  // Outro evento com mesmo título no mesmo dia não sobrescreve: recebe sufixo (2).
  const second = await json('/api/calendar/events/ev-b/note', postJson(meta));
  expect(second.status).toBe(201);
  expect(second.body.path).toBe('Eventos/2026-11-28 - Sync- Produto - Design (2).md');

  // Evento com horário de duração zero (start === end, aceito pelo Google) é permitido nos metadados.
  const zeroDuration = await json(
    '/api/calendar/events/ev-zero/note',
    postJson({
      ...meta,
      title: 'Marco',
      start: '2026-11-28T13:00:00Z',
      end: '2026-11-28T13:00:00Z',
    }),
  );
  expect(zeroDuration.status).toBe(201);
  expect((zeroDuration.body.note as { content: string }).content).toContain('· 10:00–10:00');

  // Metadados parciais ou inválidos retornam 400.
  const bad = await json(
    '/api/calendar/events/ev-c/note',
    postJson({ calendarId: WORK_CALENDAR, allDay: true, start: 'invalida' }),
  );
  expect(bad.status).toBe(400);
});

test('GET, POST e PATCH de eventos enriquecem notePath (inclusive em cache desatualizado)', async () => {
  const { json, connect, google } = await googleClient();
  await connect();

  const before = await json(WEEK);
  const beforeEvents = before.body.events as Array<{ id: string; notePath: string | null }>;
  expect(beforeEvents.every((e) => e.notePath === null)).toBe(true);

  const createdNote = await json(
    '/api/calendar/events/reuniao/note',
    postJson({ calendarId: WORK_CALENDAR, timeZone: 'America/Sao_Paulo' }),
  );
  const expectedPath = createdNote.body.path as string;

  const after = await json(WEEK);
  const afterEvents = after.body.events as Array<{ id: string; notePath: string | null }>;
  expect(afterEvents.find((e) => e.id === 'reuniao')?.notePath).toBe(expectedPath);
  expect(afterEvents.find((e) => e.id === 'feriado')?.notePath).toBeNull();

  // PATCH de evento com nota mantém notePath preenchido.
  const patched = await json('/api/calendar/events/reuniao', {
    method: 'PATCH',
    body: JSON.stringify({
      calendarId: WORK_CALENDAR,
      title: 'Reunião atualizada',
      allDay: false,
      start: '2026-11-28T10:00:00-03:00',
      end: '2026-11-28T11:00:00-03:00',
    }),
  });
  expect((patched.body.event as { notePath: string | null }).notePath).toBe(expectedPath);

  // POST de evento novo retorna notePath: null.
  const createdEvent = await json(
    '/api/calendar/events',
    postJson({
      calendarId: FAKE_EMAIL,
      title: 'Novo evento',
      allDay: true,
      start: '2026-12-01',
      end: '2026-12-02',
    }),
  );
  expect((createdEvent.body.event as { notePath: string | null }).notePath).toBeNull();

  // Com Google fora do ar (cache stale), notePath ainda reflete o estado vivo do índice.
  google.state.mode = 'down';
  const stale = await json(WEEK);
  expect(stale.status).toBe(200);
  expect(stale.body.stale).toBe(true);
  const staleEvents = stale.body.events as Array<{ id: string; notePath: string | null }>;
  expect(staleEvents.find((e) => e.id === 'reuniao')?.notePath).toBe(expectedPath);
});

test('chamadas simultâneas para dois eventos com o mesmo título não falham por colisão', async () => {
  const { json } = await googleClient();
  const base = {
    calendarId: WORK_CALENDAR,
    timeZone: 'America/Sao_Paulo',
    title: 'Sync Concorrente',
    allDay: false,
    start: '2026-11-28T13:00:00Z',
    end: '2026-11-28T14:00:00Z',
  };

  const [a, b] = await Promise.all([
    json('/api/calendar/events/ev-race-1/note', postJson(base)),
    json('/api/calendar/events/ev-race-2/note', postJson(base)),
  ]);

  expect(a.status).toBe(201);
  expect(b.status).toBe(201);
  expect(a.body.path).not.toBe(b.body.path);
  expect([a.body.path, b.body.path].sort()).toEqual([
    'Eventos/2026-11-28 - Sync Concorrente (2).md',
    'Eventos/2026-11-28 - Sync Concorrente.md',
  ]);
});
