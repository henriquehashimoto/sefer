import { Check, Monitor, Moon, Sun, Trash2, Upload, X } from 'lucide-react';
import { type ChangeEvent, useEffect, useRef } from 'react';
import type { ColorScheme, CssAsset } from '../api.ts';

type SettingsModalProps = {
  open: boolean;
  colorScheme: ColorScheme;
  activeTheme?: string | null;
  themes?: CssAsset[];
  onChangeColorScheme: (mode: ColorScheme) => void;
  onSelectTheme?: (name: string | null) => void;
  onUploadTheme?: (name: string, css: string) => void;
  onDeleteTheme?: (name: string) => void;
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
  activeTheme = null,
  themes = [],
  onChangeColorScheme,
  onSelectTheme,
  onUploadTheme,
  onDeleteTheme,
  onClose,
}: SettingsModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !onUploadTheme) return;
    const name = file.name.replace(/\.css$/i, '').trim();
    if (!name) return;
    const css = await file.text();
    onUploadTheme(name, css);
  }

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

          <section className="space-y-2.5 border-t border-line pt-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-fg">Tema</h3>
                <p className="text-xs text-muted">
                  Temas CSS compatíveis com o Obsidian salvos em <code>.sefer/themes/</code>.
                </p>
              </div>
              {onUploadTheme && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".css,text/css"
                    aria-label="Importar arquivo de tema CSS"
                    onChange={(e) => void handleFileChange(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-bg-alt px-2.5 py-1.5 text-xs font-medium text-fg hover:bg-hover"
                  >
                    <Upload size={13} />
                    <span>Importar .css</span>
                  </button>
                </>
              )}
            </div>

            <ul className="space-y-1.5" aria-label="Temas disponíveis">
              <li
                className={`flex items-center justify-between rounded-lg border px-3 py-2 ${
                  activeTheme === null ? 'border-accent bg-accent/10' : 'border-line bg-bg-alt'
                }`}
              >
                <button
                  type="button"
                  aria-pressed={activeTheme === null}
                  onClick={() => onSelectTheme?.(null)}
                  className="flex flex-1 items-center gap-2 text-left text-sm font-medium text-fg"
                >
                  <span className="inline-flex h-4 w-4 items-center justify-center text-accent">
                    {activeTheme === null && <Check size={14} />}
                  </span>
                  <span>Sefer (Padrão)</span>
                </button>
              </li>

              {themes.map((theme) => {
                const isSelected = activeTheme === theme.name;
                return (
                  <li
                    key={theme.name}
                    className={`flex items-center justify-between rounded-lg border px-3 py-2 ${
                      isSelected ? 'border-accent bg-accent/10' : 'border-line bg-bg-alt'
                    }`}
                  >
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => onSelectTheme?.(theme.name)}
                      className="flex flex-1 items-center gap-2 text-left text-sm font-medium text-fg"
                    >
                      <span className="inline-flex h-4 w-4 items-center justify-center text-accent">
                        {isSelected && <Check size={14} />}
                      </span>
                      <span className="truncate">{theme.name}</span>
                    </button>
                    {onDeleteTheme && (
                      <button
                        type="button"
                        aria-label={`Excluir tema ${theme.name}`}
                        title={`Excluir tema ${theme.name}`}
                        onClick={() => onDeleteTheme(theme.name)}
                        className="rounded p-1 text-muted hover:bg-hover hover:text-danger"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
