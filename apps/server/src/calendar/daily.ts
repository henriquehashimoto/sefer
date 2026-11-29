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
import { formatTimeInTimeZone, resolveTimeZone } from './event-note.ts';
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
  timeZone: string,
): number {
  const guessMs = Date.UTC(year, month - 1, day, 0, 0, 0);
  const candidateMs = guessMs - timeZoneOffsetMs(guessMs, timeZone);
  return guessMs - timeZoneOffsetMs(candidateMs, timeZone);
}

function dayWindowInTimeZone(date: ParsedIsoDate, timeZone: string) {
  const startMs = wallClockMidnightUtcMs(date.year, date.month, date.day, timeZone);
  const next = new Date(Date.UTC(date.year, date.month - 1, date.day + 1));
  const endExclusiveMs = wallClockMidnightUtcMs(
    next.getUTCFullYear(),
    next.getUTCMonth() + 1,
    next.getUTCDate(),
    timeZone,
  );
  return {
    startMs,
    endExclusiveMs,
    from: new Date(startMs).toISOString(),
    to: new Date(endExclusiveMs).toISOString(),
  };
}

function filterEventsForDay(
  events: CalendarEvent[],
  dateIso: string,
  startMs: number,
  endExclusiveMs: number,
  hiddenCalendars: readonly string[],
): CalendarEvent[] {
  const hidden = new Set(hiddenCalendars);
  return events.filter((event) => {
    if (hidden.has(event.calendarId)) return false;
    if (event.allDay) {
      return event.start <= dateIso && dateIso < event.end;
    }
    const evStart = Date.parse(event.start);
    const evEnd = Date.parse(event.end);
    if (!Number.isFinite(evStart) || !Number.isFinite(evEnd)) return false;
    if (evStart === evEnd) return evStart >= startMs && evStart < endExclusiveMs;
    return evEnd > startMs && evStart < endExclusiveMs;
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

  const formatTitle = (event: CalendarEvent) => {
    const cleanTitle = event.title.replace(/[\r\n]+/g, ' ').trim() || '(sem título)';
    const notePath = eventNoteMap.get(event.id);
    return notePath ? `[[${stripMd(notePath)}|${cleanTitle}]]` : cleanTitle;
  };

  const lines: string[] = [];
  for (const event of allDay) {
    lines.push(`- **Dia inteiro** — ${formatTitle(event)}`);
  }
  for (const event of timed) {
    const startTime = formatTimeInTimeZone(event.start, timeZone);
    const endTime = formatTimeInTimeZone(event.end, timeZone);
    lines.push(`- **${startTime}–${endTime}** — ${formatTitle(event)}`);
  }
  return lines.join('\n');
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
  from: string,
  to: string,
): Promise<{ events: CalendarEvent[]; eventsUnavailable: boolean }> {
  try {
    const res = await calendar.listEvents(from, to);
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
  const { events: rawEvents, eventsUnavailable } = await loadEventsForDaily(
    calendar,
    window.from,
    window.to,
  );
  const settings = readSettings(vaultDir);
  const dayEvents = filterEventsForDay(
    rawEvents,
    date.iso,
    window.startMs,
    window.endExclusiveMs,
    settings.hiddenCalendars ?? [],
  );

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
