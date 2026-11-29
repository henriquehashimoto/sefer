import { existsSync } from 'node:fs';
import type { Indexer } from '../index/indexer.ts';
import {
  ConflictError,
  type NoteFile,
  NotFoundError,
  readNote,
  resolveVaultPath,
  writeNote,
} from '../vault/service.ts';
import type { CalendarEvent } from './service.ts';

const DEFAULT_TIME_ZONE = 'America/Sao_Paulo';
const MAX_TITLE_LEN = 100;
// biome-ignore lint/suspicious/noControlCharactersInRegex: remove caracteres de controle de nomes de arquivo
const INVALID_FILENAME_CHARS_RE = /[\\/:*?"<>|\x00-\x1f\x7f]/g;
const SAFE_YAML_BARE_RE = /^[A-Za-z0-9_][A-Za-z0-9_.@+-]*$/;
const YAML_RESERVED_RE = /^(true|false|null|~)$/i;

export function resolveTimeZone(timeZone?: string): string {
  const candidate = timeZone?.trim();
  if (!candidate) return DEFAULT_TIME_ZONE;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

function formatParts(iso: string, timeZone: string, options: Intl.DateTimeFormatOptions) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, ...options }).formatToParts(
    new Date(iso),
  );
  return (type: string) => parts.find((p) => p.type === type)?.value ?? '';
}

export function formatDateInTimeZone(dateOrIso: Date | string, timeZone: string): string {
  const iso = typeof dateOrIso === 'string' ? dateOrIso : dateOrIso.toISOString();
  const get = formatParts(iso, timeZone, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function extractEventDate(event: CalendarEvent, timeZone: string): string {
  if (event.allDay) return event.start.slice(0, 10);
  return formatDateInTimeZone(event.start, timeZone);
}

export function formatTimeInTimeZone(iso: string, timeZone: string): string {
  const get = formatParts(iso, timeZone, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return `${get('hour')}:${get('minute')}`;
}

export function normalizeEventTitle(title: string): string {
  return title.replace(/[\r\n]+/g, ' ').trim() || '(sem título)';
}

export function formatEventTimeLabel(event: CalendarEvent, timeZone: string): string {
  return event.allDay
    ? 'Dia inteiro'
    : `${formatTimeInTimeZone(event.start, timeZone)}–${formatTimeInTimeZone(event.end, timeZone)}`;
}

function sanitizeEventTitle(title: string): string {
  const cleaned = title
    .replace(INVALID_FILENAME_CHARS_RE, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.-]+|[\s.-]+$/g, '')
    .slice(0, MAX_TITLE_LEN)
    .replace(/^[\s.-]+|[\s.-]+$/g, '');
  if (!cleaned || cleaned === '.' || cleaned === '..') return 'Evento';
  return cleaned;
}

function formatYamlScalar(value: string): string {
  const singleLine = value.replace(/[\r\n]+/g, ' ').trim();
  if (singleLine && SAFE_YAML_BARE_RE.test(singleLine) && !YAML_RESERVED_RE.test(singleLine)) {
    return singleLine;
  }
  if (!singleLine.includes("'")) return `'${singleLine}'`;
  if (!singleLine.includes('"') && !singleLine.includes('\\')) return `"${singleLine}"`;
  return JSON.stringify(singleLine);
}

export function buildEventNotePath(
  event: CalendarEvent,
  timeZone: string | undefined,
  pathExists: (relPath: string) => boolean,
): string {
  const tz = resolveTimeZone(timeZone);
  const date = extractEventDate(event, tz);
  const safeTitle = sanitizeEventTitle(event.title);
  const base = `Eventos/${date} - ${safeTitle}.md`;
  if (!pathExists(base)) return base;

  let suffix = 2;
  while (true) {
    const candidate = `Eventos/${date} - ${safeTitle} (${suffix}).md`;
    if (!pathExists(candidate)) return candidate;
    suffix += 1;
  }
}

export function renderEventNote(event: CalendarEvent, timeZone?: string): string {
  const tz = resolveTimeZone(timeZone);
  const date = extractEventDate(event, tz);
  const heading = normalizeEventTitle(event.title);
  const timeLabel = formatEventTimeLabel(event, tz);
  const description = event.description.replace(/\r\n/g, '\n').trim();

  const lines = [
    '---',
    `event: ${formatYamlScalar(event.id)}`,
    `calendar: ${formatYamlScalar(event.calendarId)}`,
    `date: ${formatYamlScalar(date)}`,
    '---',
    '',
    `# ${heading}`,
    '',
    `- **Data:** [[Daily/${date}|${date}]] · ${timeLabel}`,
  ];

  if (description) {
    lines.push(`- **Descrição:** ${description.replace(/\n/g, '\n  ')}`);
  }

  lines.push('', '## Notas', '', '');
  return lines.join('\n');
}

export type EventNoteResult = {
  path: string;
  created: boolean;
  note: NoteFile;
};

function findExistingNote(
  vaultDir: string,
  indexer: Indexer,
  eventId: string,
  calendarId: string,
): NoteFile | null {
  const existingPath = indexer.findNoteByEvent(eventId, calendarId);
  if (!existingPath) return null;
  try {
    return readNote(vaultDir, existingPath);
  } catch (err) {
    if (!(err instanceof NotFoundError)) throw err;
    indexer.removeFile(existingPath);
    return null;
  }
}

export async function openOrCreateEventNote({
  vaultDir,
  indexer,
  eventId,
  calendarId,
  timeZone,
  loadEvent,
}: {
  vaultDir: string;
  indexer: Indexer;
  eventId: string;
  calendarId: string;
  timeZone?: string;
  loadEvent: () => Promise<CalendarEvent>;
}): Promise<EventNoteResult> {
  const existing = findExistingNote(vaultDir, indexer, eventId, calendarId);
  if (existing) return { path: existing.path, created: false, note: existing };

  const event = await loadEvent();

  // Recheca após o await para evitar duplicatas em chamadas simultâneas para o mesmo evento.
  const raced = findExistingNote(vaultDir, indexer, eventId, calendarId);
  if (raced) return { path: raced.path, created: false, note: raced };

  const content = renderEventNote(event, timeZone);

  const maxAttempts = 5;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const targetPath = buildEventNotePath(event, timeZone, (relPath) =>
      existsSync(resolveVaultPath(vaultDir, relPath)),
    );
    try {
      const saved = writeNote(vaultDir, targetPath, content, null);
      indexer.indexFile(saved.path);
      return {
        path: saved.path,
        created: true,
        note: { path: saved.path, content, hash: saved.hash, mtimeMs: saved.mtimeMs },
      };
    } catch (err) {
      if (!(err instanceof ConflictError)) throw err;
      const concurrent = findExistingNote(vaultDir, indexer, eventId, calendarId);
      if (concurrent) return { path: concurrent.path, created: false, note: concurrent };
      if (attempt === maxAttempts - 1) throw err;
    }
  }

  throw new Error('unable to allocate unique event note path');
}
