import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { dayWindowInTimeZone, parseIsoDate } from '../src/calendar/daily.ts';
import { DEFAULT_DAILY_TEMPLATE } from '../src/settings/service.ts';
import { FAKE_EMAIL, WORK_CALENDAR } from './fake-google.ts';
import { googleClient } from './google-helpers.ts';

test('GET e PUT /api/templates/daily leem o padrão e salvam em .sefer/templates/daily.md', async () => {
  const { json, vaultDir } = await googleClient({ configured: false });

  const initial = await json('/api/templates/daily');
  expect(initial).toEqual({
    status: 200,
    body: { content: DEFAULT_DAILY_TEMPLATE, isCustom: false },
  });

  const custom = '# {{date_long}}\n\n{{events}}\n';
  const saved = await json('/api/templates/daily', {
    method: 'PUT',
    body: JSON.stringify({ content: custom }),
  });
  expect(saved).toEqual({ status: 200, body: { ok: true } });

  const diskPath = path.join(vaultDir, '.sefer', 'templates', 'daily.md');
  expect(existsSync(diskPath)).toBe(true);
  expect(readFileSync(diskPath, 'utf8')).toBe(custom);

  const reloaded = await json('/api/templates/daily');
  expect(reloaded).toEqual({
    status: 200,
    body: { content: custom, isCustom: true },
  });

  // Rejeita payload inválido e acima do limite de tamanho.
  expect(
    (await json('/api/templates/daily', { method: 'PUT', body: JSON.stringify({}) })).status,
  ).toBe(400);
  expect(
    (
      await json('/api/templates/daily', {
        method: 'PUT',
        body: JSON.stringify({ content: 'a'.repeat(132_000) }),
      })
    ).status,
  ).toBe(413);
});

const postDaily = (body?: unknown) => ({
  method: 'POST',
  ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
});

test('POST /api/daily/:date rejeita formatos e datas inexistentes com 400', async () => {
  const { json } = await googleClient({ configured: false });
  for (const invalid of ['ontem', '2026-2-7', '2026-02-29', '2026-02-30', '2026-13-01']) {
    expect((await json(`/api/daily/${invalid}`, postDaily())).status).toBe(400);
  }
});

test('POST /api/daily/:date injeta eventos do dia no fuso certo, respeita hiddenCalendars e gera wikilink para evento com nota', async () => {
  const { json, connect, google } = await googleClient();
  await connect();

  // Evento com horário em UTC (13:00Z–14:00Z -> 10:00–11:00 em America/Sao_Paulo) e um evento
  // no dia seguinte de dia inteiro que não pode vazar para 2026-11-27.
  google.state.events.get(FAKE_EMAIL)?.push({
    id: 'amanha',
    summary: 'Evento de amanhã',
    start: { date: '2026-11-28' },
    end: { date: '2026-11-29' },
  });
  // Evento multi-dia que inclui 2026-11-27 (início 26, fim exclusivo 28).
  google.state.events.get(FAKE_EMAIL)?.push({
    id: 'semana-dev',
    summary: 'Semana Dev',
    start: { date: '2026-11-26' },
    end: { date: '2026-11-28' },
  });

  // Cria nota vinculada para "reuniao" antes da daily note.
  const eventNote = await json('/api/calendar/events/reuniao/note', {
    method: 'POST',
    body: JSON.stringify({ calendarId: WORK_CALENDAR, timeZone: 'America/Sao_Paulo' }),
  });
  expect(eventNote.status).toBe(201);
  const linkedPath = (eventNote.body.path as string).replace(/\.md$/, '');

  const created = await json('/api/daily/2026-11-27', postDaily({ timeZone: 'America/Sao_Paulo' }));
  expect(created.status).toBe(201);
  expect(created.body.created).toBe(true);
  expect(created.body.eventsUnavailable).toBe(false);

  const note = created.body.note as { path: string; content: string; hash: string };
  expect(note.path).toBe('Daily/2026-11-27.md');
  expect(note.content).toContain('# 2026-11-27');
  expect(note.content).toContain('- **Dia inteiro** — Feriado');
  expect(note.content).toContain('- **Dia inteiro** — Semana Dev');
  expect(note.content).toContain(`- **10:00–11:00** — [[${linkedPath}|Reunião de equipe]]`);
  expect(note.content).not.toContain('Evento de amanhã');

  // Ordem: dia inteiro (alfabética) antes de eventos com horário (cronológica).
  const idxHoliday = note.content.indexOf('Feriado');
  const idxDevWeek = note.content.indexOf('Semana Dev');
  const idxGym = note.content.indexOf('Academia');
  const idxMeeting = note.content.indexOf('Reunião de equipe');
  expect(idxHoliday).toBeLessThan(idxDevWeek);
  expect(idxDevWeek).toBeLessThan(idxGym);
  expect(idxGym).toBeLessThan(idxMeeting);

  // Ocultar agenda Trabalho exclui eventos dela ao criar outro dia.
  await json('/api/settings', {
    method: 'PUT',
    body: JSON.stringify({ hiddenCalendars: [WORK_CALENDAR] }),
  });
  google.state.events.get(WORK_CALENDAR)?.push({
    id: 'oculta',
    summary: 'Reunião oculta',
    start: { dateTime: '2026-11-28T14:00:00Z' },
    end: { dateTime: '2026-11-28T15:00:00Z' },
  });
  const day28 = await json('/api/daily/2026-11-28', postDaily({ timeZone: 'America/Sao_Paulo' }));
  expect(day28.status).toBe(201);
  const day28Content = (day28.body.note as { content: string }).content;
  expect(day28Content).toContain('- **Dia inteiro** — Evento de amanhã');
  expect(day28Content).not.toContain('Reunião oculta');
});

test('POST /api/daily/:date aplica template customizado sem re-expandir títulos e preserva daily existente', async () => {
  const { json, connect, google } = await googleClient();
  await connect();

  google.state.events.get(FAKE_EMAIL)?.push({
    id: 'literal-placeholder',
    summary: 'Revisar {{date}}',
    start: { date: '2026-11-28' },
    end: { date: '2026-11-29' },
  });

  await json('/api/templates/daily', {
    method: 'PUT',
    body: JSON.stringify({
      content: '---\ndate: {{date}}\n---\n# {{date_long}}\n\n{{events}}\n\n## Diário\n',
    }),
  });

  const created = await json('/api/daily/2026-11-28', postDaily({ timeZone: 'America/Sao_Paulo' }));
  expect(created.status).toBe(201);
  const note = created.body.note as { path: string; content: string; hash: string };
  expect(note.content).toContain('date: 2026-11-28');
  expect(note.content).toContain('# sábado, 28 de novembro de 2026');
  expect(note.content).toContain('- **Dia inteiro** — Revisar {{date}}');

  // Edita a daily note e tenta abrir de novo: preserva conteúdo sem reinserir eventos.
  const edited = `${note.content}\nAnotação manual preservada.\n`;
  await json('/api/note?path=Daily%2F2026-11-28.md', {
    method: 'PUT',
    body: JSON.stringify({ content: edited, baseHash: note.hash }),
  });

  const reopened = await json(
    '/api/daily/2026-11-28',
    postDaily({ timeZone: 'America/Sao_Paulo' }),
  );
  expect(reopened.status).toBe(200);
  expect(reopened.body.created).toBe(false);
  expect(reopened.body.eventsUnavailable).toBe(false);
  expect((reopened.body.note as { content: string }).content).toBe(edited);
});

test('POST /api/daily/:date degrada graciosamente sem Google, com Google fora do ar, revogado e sob concorrência', async () => {
  // Sem Google configurado: cria normalmente com lista vazia e eventsUnavailable: false.
  const unconfigured = await googleClient({ configured: false });
  const d1 = await unconfigured.json('/api/daily/2026-11-28', postDaily());
  expect(d1.status).toBe(201);
  expect(d1.body.eventsUnavailable).toBe(false);
  expect((d1.body.note as { content: string }).content).toContain('- Nenhum evento agendado.');

  // Google configurado mas não conectado: idem.
  const { json, connect, google, clock } = await googleClient();
  const d2 = await json('/api/daily/2026-11-28', postDaily());
  expect(d2.status).toBe(201);
  expect(d2.body.eventsUnavailable).toBe(false);

  // Google conectado mas fora do ar sem cache: cria a nota com eventsUnavailable: true.
  await connect();
  google.state.mode = 'down';
  const dDown = await json('/api/daily/2026-11-27', postDaily({ timeZone: 'America/Sao_Paulo' }));
  expect(dDown.status).toBe(201);
  expect(dDown.body.eventsUnavailable).toBe(true);
  expect((dDown.body.note as { content: string }).content).toContain('- Nenhum evento agendado.');

  // Google fora do ar COM janela semanal em cache: aproveita o cache para preencher eventos.
  google.state.mode = 'ok';
  await json('/api/calendar/events?from=2026-11-24T00:00:00Z&to=2026-12-05T00:00:00Z');
  google.state.mode = 'down';
  const dCached = await json('/api/daily/2026-12-01', postDaily({ timeZone: 'America/Sao_Paulo' }));
  expect(dCached.status).toBe(201);
  expect(dCached.body.eventsUnavailable).toBe(false);
  expect((dCached.body.note as { content: string }).content).toContain(
    '- **Dia inteiro** — Conferência',
  );

  // Token revogado COM janela em cache: aproveita o cache sem marcar indisponível.
  google.state.mode = 'revoked';
  clock.advance(2 * 60 * 60_000);
  const dRevokedCached = await json(
    '/api/daily/2026-12-02',
    postDaily({ timeZone: 'America/Sao_Paulo' }),
  );
  expect(dRevokedCached.status).toBe(201);
  expect(dRevokedCached.body.eventsUnavailable).toBe(false);
  expect((dRevokedCached.body.note as { content: string }).content).toContain(
    '- **Dia inteiro** — Conferência',
  );

  // Token revogado SEM cache para o dia: não bloqueia criação, sinaliza eventsUnavailable: true.
  const dRevoked = await json('/api/daily/2026-12-10', postDaily());
  expect(dRevoked.status).toBe(201);
  expect(dRevoked.body.eventsUnavailable).toBe(true);

  // Chamadas simultâneas para o mesmo dia não falham nem sobrescrevem.
  google.state.mode = 'ok';
  await connect();
  const [r1, r2] = await Promise.all([
    json('/api/daily/2026-12-15', postDaily()),
    json('/api/daily/2026-12-15', postDaily()),
  ]);
  expect([r1.status, r2.status].sort()).toEqual([200, 201]);
  expect([r1.body.created, r2.body.created].sort()).toEqual([false, true]);
});

test('dayWindowInTimeZone não recua para a véspera em início de horário de verão à meia-noite', () => {
  // Em 2018-11-04 em America/Sao_Paulo, 00:00 saltou para 01:00 (UTC-3 -> UTC-2).
  // O primeiro instante do dia 4 foi 2018-11-04T03:00:00Z (e não 02:00:00Z, que ainda era dia 3 às 23:00).
  const parsed = parseIsoDate('2018-11-04');
  expect(parsed).not.toBeNull();
  if (!parsed) return;
  const win = dayWindowInTimeZone(parsed, 'America/Sao_Paulo');
  expect(win.from).toBe('2018-11-04T03:00:00.000Z');
  expect(win.to).toBe('2018-11-05T02:00:00.000Z');
});
