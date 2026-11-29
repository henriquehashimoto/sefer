import { stripMd } from '@sefer/markdown';
import {
  GoogleNotConfiguredError,
  GoogleNotConnectedError,
  GoogleReauthError,
  GoogleRequestError,
  GoogleUnavailableError,
} from '../google/service.ts';
import type { Indexer } from '../index/indexer.ts';
import { readDailyTemplate, readSettings } from '../settings/service.ts';
import {
  ConflictError,
  type NoteFile,
  NotFoundError,
  readNote,
  writeNote,
} from '../vault/service.ts';
import {
  formatDateInTimeZone,
  formatEventTimeLabel,
  normalizeEventTitle,
  resolveTimeZone,
} from './event-note.ts';
import type { CalendarEvent, CalendarService } from './service.ts';

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const COLLATOR = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
const LONG_DATE_FORMAT = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'full',
  timeZone: 'UTC',
});

export type ParsedIsoDate = {
  year: number;
  month: number;
  day: number;
  iso: string;
};

type DayWindow = {
  startMs: number;
  endExclusiveMs: number;
  from: string;
  to: string;
};

export function parseIsoDate(raw: string): ParsedIsoDate | null {
  const match = ISO_DATE_RE.exec(raw);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day, iso: raw };
}

function timeZoneOffsetMs(utcMs: number, timeZone: string): number {
  const wholeSecondMs = Math.trunc(utcMs / 1000) * 1000;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(wholeSecondMs));
  const num = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const wallAsUtcMs = Date.UTC(
    num('year'),
    num('month') - 1,
    num('day'),
    num('hour'),
    num('minute'),
    num('second'),
  );
  return wallAsUtcMs - wholeSecondMs;
}

function wallClockMidnightUtcMs(
  year: number,
  month: number,
  day: number,
  targetIso: string,
  timeZone: string,
): number {
  const guessMs = Date.UTC(year, month - 1, day, 0, 0, 0);
  const candidateMs = guessMs - timeZoneOffsetMs(guessMs, timeZone);
  const refinedMs = guessMs - timeZoneOffsetMs(candidateMs, timeZone);
  // Em dias de início de horário de verão à meia-noite (00:00 -> 01:00), refinedMs recua para a
  // véspera; nesse caso candidateMs já é o primeiro instante válido do dia alvo.
  return formatDateInTimeZone(new Date(refinedMs), timeZone) === targetIso
    ? refinedMs
    : candidateMs;
}

export function dayWindowInTimeZone(date: ParsedIsoDate, timeZone: string): DayWindow {
  const startMs = wallClockMidnightUtcMs(date.year, date.month, date.day, date.iso, timeZone);
  const next = new Date(Date.UTC(date.year, date.month - 1, date.day + 1));
  const nextY = next.getUTCFullYear();
  const nextM = next.getUTCMonth() + 1;
  const nextD = next.getUTCDate();
  const nextIso = `${String(nextY).padStart(4, '0')}-${String(nextM).padStart(2, '0')}-${String(nextD).padStart(2, '0')}`;
  const endExclusiveMs = wallClockMidnightUtcMs(nextY, nextM, nextD, nextIso, timeZone);
  return {
    startMs,
    endExclusiveMs,
    from: new Date(startMs).toISOString(),
    to: new Date(endExclusiveMs).toISOString(),
  };
}

function filterEventsForDay(
  events: CalendarEvent[],
  date: ParsedIsoDate,
  window: DayWindow,
  hiddenCalendars: readonly string[],
): CalendarEvent[] {
  const hidden = new Set(hiddenCalendars);
  return events.filter((event) => {
    if (hidden.has(event.calendarId)) return false;
    if (event.allDay) {
      return event.start <= date.iso && date.iso < event.end;
    }
    const evStart = Date.parse(event.start);
    const evEnd = Date.parse(event.end);
    if (!Number.isFinite(evStart) || !Number.isFinite(evEnd)) return false;
    if (evStart === evEnd) return evStart >= window.startMs && evStart < window.endExclusiveMs;
    return evEnd > window.startMs && evStart < window.endExclusiveMs;
  });
}

function formatDailyEvents(
  events: CalendarEvent[],
  eventNoteMap: ReadonlyMap<string, string>,
  timeZone: string,
): string {
  if (events.length === 0) return '- Nenhum evento agendado.';

  const allDay = events.filter((e) => e.allDay).sort((a, b) => COLLATOR.compare(a.title, b.title));
  const timed = events
    .filter((e) => !e.allDay)
    .sort(
      (a, b) => Date.parse(a.start) - Date.parse(b.start) || COLLATOR.compare(a.title, b.title),
    );

  const formatLine = (event: CalendarEvent) => {
    const cleanTitle = normalizeEventTitle(event.title);
    const notePath = eventNoteMap.get(event.id);
    const label = notePath ? `[[${stripMd(notePath)}|${cleanTitle}]]` : cleanTitle;
    return `- **${formatEventTimeLabel(event, timeZone)}** — ${label}`;
  };

  return [...allDay, ...timed].map(formatLine).join('\n');
}

function renderDailyNote(template: string, date: ParsedIsoDate, eventsMarkdown: string): string {
  const longDate = LONG_DATE_FORMAT.format(
    new Date(Date.UTC(date.year, date.month - 1, date.day, 12)),
  );
  const values: Record<string, string> = {
    date: date.iso,
    date_long: longDate,
    events: eventsMarkdown,
  };
  return template.replace(
    /\{\{(date|date_long|events)\}\}/g,
    (_, key: string) => values[key] ?? '',
  );
}

export type DailyNoteResult = {
  note: NoteFile;
  created: boolean;
  eventsUnavailable: boolean;
};

async function loadEventsForDaily(
  calendar: CalendarService,
  window: DayWindow,
): Promise<{ events: CalendarEvent[]; eventsUnavailable: boolean }> {
  try {
    const res = await calendar.listEvents(window.from, window.to);
    return { events: res.events, eventsUnavailable: false };
  } catch (err) {
    if (err instanceof GoogleNotConfiguredError || err instanceof GoogleNotConnectedError) {
      return { events: [], eventsUnavailable: false };
    }
    if (
      err instanceof GoogleUnavailableError ||
      err instanceof GoogleReauthError ||
      err instanceof GoogleRequestError
    ) {
      const cached = calendar.getCachedEvents(window.from, window.to);
      if (cached) return { events: cached, eventsUnavailable: false };
      return { events: [], eventsUnavailable: true };
    }
    throw err;
  }
}

export async function openOrCreateDailyNote({
  vaultDir,
  indexer,
  calendar,
  date,
  timeZone,
}: {
  vaultDir: string;
  indexer: Indexer;
  calendar: CalendarService;
  date: ParsedIsoDate;
  timeZone?: string;
}): Promise<DailyNoteResult> {
  const dailyPath = `Daily/${date.iso}.md`;

  try {
    return { note: readNote(vaultDir, dailyPath), created: false, eventsUnavailable: false };
  } catch (err) {
    if (!(err instanceof NotFoundError)) throw err;
  }

  const tz = resolveTimeZone(timeZone);
  const window = dayWindowInTimeZone(date, tz);
  const { events: rawEvents, eventsUnavailable } = await loadEventsForDaily(calendar, window);
  const settings = readSettings(vaultDir);
  const dayEvents = filterEventsForDay(rawEvents, date, window, settings.hiddenCalendars ?? []);

  const eventsMarkdown = formatDailyEvents(dayEvents, indexer.getEventNoteMap(), tz);
  const { content: template } = readDailyTemplate(vaultDir);
  const content = renderDailyNote(template, date, eventsMarkdown);

  try {
    const saved = writeNote(vaultDir, dailyPath, content, null);
    indexer.indexFile(saved.path);
    return {
      note: { path: saved.path, content, hash: saved.hash, mtimeMs: saved.mtimeMs },
      created: true,
      eventsUnavailable,
    };
  } catch (err) {
    if (err instanceof ConflictError) {
      return { note: readNote(vaultDir, dailyPath), created: false, eventsUnavailable: false };
    }
    throw err;
  }
}
