import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

const STORAGE_KEY = 'sefer.miniCalendar.open';
const WEEKDAYS = [
  { key: 'dom', label: 'D' },
  { key: 'seg', label: 'S' },
  { key: 'ter', label: 'T' },
  { key: 'qua', label: 'Q' },
  { key: 'qui', label: 'Q' },
  { key: 'sex', label: 'S' },
  { key: 'sab', label: 'S' },
] as const;
const MONTH_FORMAT = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const pad = (n: number) => String(n).padStart(2, '0');

export function localTodayIso(now = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function parseMonthFromIso(iso: string): { year: number; month: number } | null {
  const match = ISO_DATE_RE.exec(iso);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]) - 1 };
}

function readInitialOpen(): boolean {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

type DayCell = {
  iso: string;
  dayNumber: number;
  inMonth: boolean;
};

function buildMonthGrid(year: number, month: number): DayCell[] {
  const firstDay = new Date(year, month, 1);
  const startWeekday = firstDay.getDay(); // 0 = domingo
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const totalCells = Math.ceil((startWeekday + daysInMonth) / 7) * 7;

  const cells: DayCell[] = [];
  for (let idx = 0; idx < totalCells; idx++) {
    const d = new Date(year, month, 1 - startWeekday + idx);
    const iso = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    cells.push({
      iso,
      dayNumber: d.getDate(),
      inMonth: d.getMonth() === month && d.getFullYear() === year,
    });
  }
  return cells;
}

export function MiniCalendar({
  existingDates,
  activeDate = null,
  today = localTodayIso(),
  onSelectDate,
}: {
  existingDates: ReadonlySet<string>;
  activeDate?: string | null;
  today?: string;
  onSelectDate: (date: string) => void;
}) {
  const [open, setOpen] = useState(readInitialOpen);
  const [cursor, setCursor] = useState<{ year: number; month: number }>(() => {
    const fromActive = activeDate ? parseMonthFromIso(activeDate) : null;
    if (fromActive) return fromActive;
    const fromToday = parseMonthFromIso(today);
    if (fromToday) return fromToday;
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  useEffect(() => {
    if (!activeDate) return;
    const parsed = parseMonthFromIso(activeDate);
    if (!parsed) return;
    setCursor((prev) => (prev.year === parsed.year && prev.month === parsed.month ? prev : parsed));
  }, [activeDate]);

  function toggleOpen() {
    setOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_KEY, String(next));
      } catch {
        // Sem storage (aba privada)
      }
      return next;
    });
  }

  function shiftMonth(delta: -1 | 1) {
    setCursor((prev) => {
      const next = new Date(prev.year, prev.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  }

  const cells = useMemo(
    () => buildMonthGrid(cursor.year, cursor.month),
    [cursor.year, cursor.month],
  );
  const monthLabel = useMemo(() => {
    const formatted = MONTH_FORMAT.format(new Date(cursor.year, cursor.month, 15));
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  }, [cursor.year, cursor.month]);

  return (
    <section data-testid="mini-calendar" className="shrink-0 border-b border-line">
      <div className="flex items-center justify-between px-2.5 py-1.5">
        <button
          type="button"
          aria-expanded={open}
          onClick={toggleOpen}
          className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-muted uppercase hover:text-fg"
        >
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          <Calendar size={12} />
          <span>Diário</span>
        </button>
        {open && (
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              aria-label="Mês anterior"
              title="Mês anterior"
              onClick={() => shiftMonth(-1)}
              className="rounded p-1 text-muted hover:bg-hover hover:text-fg"
            >
              <ChevronLeft size={14} />
            </button>
            <button
              type="button"
              aria-label="Próximo mês"
              title="Próximo mês"
              onClick={() => shiftMonth(1)}
              className="rounded p-1 text-muted hover:bg-hover hover:text-fg"
            >
              <ChevronRight size={14} />
            </button>
          </div>
        )}
      </div>

      {open && (
        <div className="px-2.5 pb-2">
          <div className="mb-1 text-center text-xs font-medium text-fg">{monthLabel}</div>
          <div className="mb-0.5 grid grid-cols-7 text-center text-[10px] font-medium text-muted">
            {WEEKDAYS.map((day) => (
              <span key={day.key} aria-hidden="true" className="py-0.5">
                {day.label}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-y-0.5">
            {cells.map((cell) => {
              const isToday = cell.iso === today;
              const isActive = cell.iso === activeDate;
              const hasNote = existingDates.has(cell.iso);
              return (
                <button
                  key={cell.iso}
                  type="button"
                  data-date={cell.iso}
                  data-today={isToday ? 'true' : undefined}
                  data-has-note={hasNote ? 'true' : undefined}
                  aria-current={isActive ? 'date' : undefined}
                  aria-label={`Nota diária ${cell.iso}`}
                  onClick={() => {
                    if (!cell.inMonth) {
                      const parsed = parseMonthFromIso(cell.iso);
                      if (parsed) setCursor(parsed);
                    }
                    onSelectDate(cell.iso);
                  }}
                  className={`relative mx-auto flex h-6 w-7 flex-col items-center justify-center rounded-md text-[11px] leading-none transition-colors ${
                    isActive
                      ? 'bg-accent font-semibold text-bg'
                      : cell.inMonth
                        ? 'text-fg hover:bg-hover'
                        : 'text-faint hover:bg-hover'
                  } ${isToday && !isActive ? 'ring-1 ring-accent font-semibold' : ''}`}
                >
                  <span>{cell.dayNumber}</span>
                  {hasNote && (
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 h-1 w-1 rounded-full ${isActive ? 'bg-bg' : 'bg-accent'}`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
