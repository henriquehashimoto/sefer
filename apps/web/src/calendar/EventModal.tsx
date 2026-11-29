import { FilePlus, FileText, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import type { Calendar, EventInput } from '../api.ts';
import { draftToInput, type EventDraft, toggleAllDay, validateDraft } from './draft.ts';

const field =
  'w-full rounded-lg border border-line bg-bg px-3 py-1.5 text-sm text-fg focus:border-accent focus:outline-none';
const label = 'block space-y-1 text-xs font-medium text-muted';

export function EventModal({
  draft: initial,
  calendars,
  onSave,
  onDelete,
  onOpenNote,
  onClose,
}: {
  draft: EventDraft;
  calendars: Calendar[];
  onSave: (input: EventInput) => Promise<void>;
  onDelete?: () => Promise<void>;
  onOpenNote?: () => Promise<void>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [openingNote, setOpeningNote] = useState(false);
  const isEdit = Boolean(initial.id);
  const hasNote = Boolean(initial.notePath);
  const busy = saving || openingNote;
  const set = (patch: Partial<EventDraft>) => setDraft((d) => ({ ...d, ...patch }));

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const invalid = validateDraft(draft);
    setError(invalid);
    if (invalid) return;
    setSaving(true);
    try {
      await onSave(draftToInput(draft));
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!onDelete) return;
    const scope = initial.recurring ? ' (só esta ocorrência)' : '';
    if (!window.confirm(`Excluir "${initial.title}"${scope}?`)) return;
    setSaving(true);
    try {
      await onDelete();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Não foi possível excluir.');
    } finally {
      setSaving(false);
    }
  }

  async function handleOpenNote() {
    if (!onOpenNote) return;
    setError(null);
    setOpeningNote(true);
    try {
      await onOpenNote();
    } catch (err) {
      setError(
        err instanceof Error && err.message ? err.message : 'Não foi possível abrir a nota.',
      );
    } finally {
      setOpeningNote(false);
    }
  }

  const inputType = draft.allDay ? 'date' : 'datetime-local';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Fechar evento"
        onClick={onClose}
        className="fixed inset-0 bg-black/45"
      />
      <form
        role="dialog"
        aria-modal="true"
        aria-label={isEdit ? 'Editar evento' : 'Novo evento'}
        onSubmit={(e) => void handleSubmit(e)}
        className="relative z-10 w-full max-w-md space-y-4 rounded-xl border border-line bg-bg p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-fg">
            {isEdit ? 'Editar evento' : 'Novo evento'}
          </h2>
          <div className="flex items-center gap-1.5">
            {isEdit && onOpenNote && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleOpenNote()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-bg-alt px-2.5 py-1 text-xs font-medium text-fg hover:bg-hover disabled:opacity-60"
              >
                {hasNote ? <FileText size={13} /> : <FilePlus size={13} />}
                <span>{hasNote ? 'Abrir nota' : 'Criar nota'}</span>
              </button>
            )}
            <button
              type="button"
              aria-label="Fechar"
              onClick={onClose}
              className="rounded-md p-1 text-muted hover:bg-hover hover:text-fg"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <label className={label}>
          <span>Título</span>
          <input
            className={field}
            value={draft.title}
            onChange={(e) => set({ title: e.target.value })}
            // biome-ignore lint/a11y/noAutofocus: foco no título ao abrir o modal
            autoFocus
          />
        </label>

        <label className={label}>
          <span>Agenda</span>
          <select
            className={field}
            value={draft.calendarId}
            disabled={isEdit}
            onChange={(e) => set({ calendarId: e.target.value })}
          >
            {calendars.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-2 text-sm text-fg">
          <input type="checkbox" checked={draft.allDay} onChange={() => setDraft(toggleAllDay)} />
          Dia inteiro
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className={label}>
            <span>Início</span>
            <input
              type={inputType}
              className={field}
              value={draft.start}
              onChange={(e) => set({ start: e.target.value })}
            />
          </label>
          <label className={label}>
            <span>Fim</span>
            <input
              type={inputType}
              className={field}
              value={draft.end}
              onChange={(e) => set({ end: e.target.value })}
            />
          </label>
        </div>

        <label className={label}>
          <span>Descrição</span>
          <textarea
            className={`${field} min-h-20`}
            value={draft.description}
            onChange={(e) => set({ description: e.target.value })}
          />
        </label>

        {draft.recurring && (
          <p className="text-xs text-muted">
            Evento recorrente: as alterações valem só para esta ocorrência.
          </p>
        )}

        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          {onDelete && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDelete()}
              className="mr-auto rounded-lg px-3 py-1.5 text-sm text-danger hover:bg-hover disabled:opacity-60"
            >
              Excluir
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3 py-1.5 text-sm text-muted hover:bg-hover hover:text-fg"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-bg disabled:opacity-60"
          >
            {saving ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      </form>
    </div>
  );
}
