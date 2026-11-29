import type { CalendarEvent, EventInput } from '../api.ts';

/** Estado do formulário. Datas no formato dos inputs: `AAAA-MM-DD` (dia inteiro, fim inclusivo) ou `AAAA-MM-DDTHH:mm`. */
export type EventDraft = {
  id?: string;
  recurring?: boolean;
  notePath?: string | null;
  calendarId: string;
  title: string;
  description: string;
  allDay: boolean;
  start: string;
  end: string;
};

const pad = (n: number) => String(n).padStart(2, '0');
const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localDateTime = (d: Date) => `${localDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + days);
  return localDate(d);
}

/** ISO 8601 no fuso local, com offset (ex.: `2026-11-30T14:00:00-03:00`). */
export function toIsoWithOffset(d: Date) {
  const offset = -d.getTimezoneOffset();
  const abs = Math.abs(offset);
  const sign = offset >= 0 ? '+' : '-';
  return `${localDateTime(d)}:${pad(d.getSeconds())}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** Converte início/fim do FullCalendar (fim exclusivo) para o formato da API. */
export function rangeToInput(start: Date, end: Date, allDay: boolean) {
  return allDay
    ? { start: localDate(start), end: localDate(end) }
    : { start: toIsoWithOffset(start), end: toIsoWithOffset(end) };
}

export function draftFromSelection(
  start: Date,
  end: Date,
  allDay: boolean,
  calendarId: string,
): EventDraft {
  const base = { calendarId, title: '', description: '', allDay };
  return allDay
    ? { ...base, start: localDate(start), end: addDays(localDate(end), -1) }
    : { ...base, start: localDateTime(start), end: localDateTime(end) };
}

export function draftFromEvent(e: CalendarEvent): EventDraft {
  const base = {
    id: e.id,
    recurring: e.recurring,
    notePath: e.notePath ?? null,
    calendarId: e.calendarId,
    title: e.title,
    description: e.description,
    allDay: e.allDay,
  };
  return e.allDay
    ? { ...base, start: e.start, end: addDays(e.end, -1) }
    : { ...base, start: localDateTime(new Date(e.start)), end: localDateTime(new Date(e.end)) };
}

/** Alterna dia inteiro ↔ horário mantendo as datas. */
export function toggleAllDay(d: EventDraft): EventDraft {
  return d.allDay
    ? { ...d, allDay: false, start: `${d.start}T09:00`, end: `${d.end}T10:00` }
    : { ...d, allDay: true, start: d.start.slice(0, 10), end: d.end.slice(0, 10) };
}

export function validateDraft(d: EventDraft): string | null {
  if (!d.title.trim()) return 'Informe um título.';
  const valid = d.allDay
    ? Boolean(d.start && d.end) && d.end >= d.start
    : Date.parse(d.end) > Date.parse(d.start);
  return valid ? null : 'O fim precisa ser depois do início.';
}

export function draftToInput(d: EventDraft): EventInput {
  const base = {
    calendarId: d.calendarId,
    title: d.title.trim(),
    description: d.description,
    allDay: d.allDay,
  };
  return d.allDay
    ? { ...base, start: d.start, end: addDays(d.end, 1) }
    : {
        ...base,
        start: toIsoWithOffset(new Date(d.start)),
        end: toIsoWithOffset(new Date(d.end)),
      };
}
