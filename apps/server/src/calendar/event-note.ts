import type { CalendarEvent } from './service.ts';

const DEFAULT_TIME_ZONE = 'America/Sao_Paulo';
const MAX_TITLE_LEN = 100;
// biome-ignore lint/suspicious/noControlCharactersInRegex: remove caracteres de controle de nomes de arquivo
const INVALID_FILENAME_CHARS_RE = /[\\/:*?"<>|\x00-\x1f\x7f]/g;
const SAFE_YAML_BARE_RE = /^[A-Za-z0-9_.@+-]+$/;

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

function formatDateInTimeZone(iso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function formatTimeInTimeZone(iso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('hour')}:${get('minute')}`;
}

function extractEventDate(event: CalendarEvent, timeZone: string): string {
  if (event.allDay) return event.start.slice(0, 10);
  return formatDateInTimeZone(event.start, timeZone);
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
  if (singleLine && SAFE_YAML_BARE_RE.test(singleLine)) return singleLine;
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
  const heading = event.title.replace(/[\r\n]+/g, ' ').trim() || '(sem título)';
  const timeLabel = event.allDay
    ? 'Dia inteiro'
    : `${formatTimeInTimeZone(event.start, tz)}–${formatTimeInTimeZone(event.end, tz)}`;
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
