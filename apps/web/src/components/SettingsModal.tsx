import { Monitor, Moon, Sun, X } from 'lucide-react';
import { useEffect } from 'react';
import type { ColorScheme } from '../api.ts';

type SettingsModalProps = {
  open: boolean;
  colorScheme: ColorScheme;
  onChangeColorScheme: (mode: ColorScheme) => void;
  onClose: () => void;
};

const MODES: { value: ColorScheme; label: string; icon: typeof Monitor }[] = [
  { value: 'system', label: 'Sistema', icon: Monitor },
  { value: 'light', label: 'Claro', icon: Sun },
  { value: 'dark', label: 'Escuro', icon: Moon },
];

export function SettingsModal({
  open,
  colorScheme,
  onChangeColorScheme,
  onClose,
}: SettingsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Fechar configurações"
        onClick={onClose}
        className="fixed inset-0 bg-black/45"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Configurações"
        className="relative z-10 flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-line bg-bg shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <h2 className="text-base font-semibold text-fg">Configurações</h2>
          <button
            type="button"
            aria-label="Fechar"
            onClick={onClose}
            className="rounded-md p-1 text-muted hover:bg-hover hover:text-fg"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-6 overflow-y-auto px-5 py-5">
          <section className="space-y-2.5">
            <div>
              <h3 className="text-sm font-semibold text-fg">Aparência</h3>
              <p className="text-xs text-muted">
                Escolha o esquema de cores da interface, do editor e do grafo.
              </p>
            </div>
            <fieldset className="grid grid-cols-3 gap-2 border-0 p-0" aria-label="Modo de cor">
              {MODES.map(({ value, label, icon: Icon }) => {
                const active = colorScheme === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChangeColorScheme(value)}
                    className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                      active
                        ? 'border-accent bg-accent/12 text-accent'
                        : 'border-line bg-bg-alt text-muted hover:bg-hover hover:text-fg'
                    }`}
                  >
                    <Icon size={15} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </fieldset>
          </section>
        </div>
      </div>
    </div>
  );
}
