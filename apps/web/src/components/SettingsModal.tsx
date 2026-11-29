import { Check, Monitor, Moon, Pencil, Plus, Sun, Trash2, Upload, X } from 'lucide-react';
import { type ChangeEvent, useEffect, useRef, useState } from 'react';
import type { ColorScheme, CssAsset } from '../api.ts';

type SettingsModalProps = {
  open: boolean;
  colorScheme: ColorScheme;
  activeTheme?: string | null;
  themes?: CssAsset[];
  snippets?: CssAsset[];
  enabledSnippets?: string[];
  onChangeColorScheme: (mode: ColorScheme) => void;
  onSelectTheme?: (name: string | null) => void;
  onUploadTheme?: (name: string, css: string) => void;
  onDeleteTheme?: (name: string) => void;
  onToggleSnippet?: (name: string, enabled: boolean) => void;
  onSaveSnippet?: (name: string, css: string, isNew: boolean) => Promise<void> | void;
  onLoadSnippetCss?: (name: string) => Promise<string>;
  onDeleteSnippet?: (name: string) => void;
  onLoadDailyTemplate?: () => Promise<string>;
  onSaveDailyTemplate?: (content: string) => Promise<void> | void;
  onInvalidThemeFile?: (message: string) => void;
  onClose: () => void;
};

const MODES: { value: ColorScheme; label: string; icon: typeof Monitor }[] = [
  { value: 'system', label: 'Sistema', icon: Monitor },
  { value: 'light', label: 'Claro', icon: Sun },
  { value: 'dark', label: 'Escuro', icon: Moon },
];

type SnippetEditorState = {
  mode: 'create' | 'edit';
  name: string;
  css: string;
};

export function SettingsModal({
  open,
  colorScheme,
  activeTheme = null,
  themes = [],
  snippets = [],
  enabledSnippets = [],
  onChangeColorScheme,
  onSelectTheme,
  onUploadTheme,
  onDeleteTheme,
  onToggleSnippet,
  onSaveSnippet,
  onLoadSnippetCss,
  onDeleteSnippet,
  onLoadDailyTemplate,
  onSaveDailyTemplate,
  onInvalidThemeFile,
  onClose,
}: SettingsModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [editor, setEditor] = useState<SnippetEditorState | null>(null);
  const [savingSnippet, setSavingSnippet] = useState(false);
  const [dailyTemplate, setDailyTemplate] = useState('');
  const [loadingDailyTemplate, setLoadingDailyTemplate] = useState(false);
  const [savingDailyTemplate, setSavingDailyTemplate] = useState(false);
  const [dailyTemplateLoaded, setDailyTemplateLoaded] = useState(false);

  useEffect(() => {
    if (!open) {
      setEditor(null);
      setDailyTemplateLoaded(false);
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !onLoadDailyTemplate) return;
    let cancelled = false;
    setLoadingDailyTemplate(true);
    void onLoadDailyTemplate()
      .then((content) => {
        if (cancelled) return;
        setDailyTemplate(content);
        setDailyTemplateLoaded(true);
      })
      .catch(() => {
        // Erro reportado pelo chamador
      })
      .finally(() => {
        if (!cancelled) setLoadingDailyTemplate(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, onLoadDailyTemplate]);

  if (!open) return null;

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !onUploadTheme) return;
    if (!file.name.toLowerCase().endsWith('.css')) {
      onInvalidThemeFile?.('Apenas arquivos .css podem ser importados como tema.');
      return;
    }
    const name = file.name.replace(/\.css$/i, '').trim();
    if (!name) return;
    const css = await file.text();
    onUploadTheme(name, css);
  }

  async function handleEditSnippet(name: string) {
    if (!onLoadSnippetCss) return;
    try {
      const css = await onLoadSnippetCss(name);
      setEditor({ mode: 'edit', name, css });
    } catch {
      // Erro reportado pelo chamador
    }
  }

  async function handleSubmitSnippet() {
    if (!editor || !onSaveSnippet) return;
    const cleanName = editor.name.trim();
    if (!cleanName) return;
    setSavingSnippet(true);
    try {
      await onSaveSnippet(cleanName, editor.css, editor.mode === 'create');
      setEditor(null);
    } finally {
      setSavingSnippet(false);
    }
  }

  async function handleSubmitDailyTemplate() {
    if (!onSaveDailyTemplate) return;
    setSavingDailyTemplate(true);
    try {
      await onSaveDailyTemplate(dailyTemplate);
    } catch {
      // Erro reportado pelo chamador
    } finally {
      setSavingDailyTemplate(false);
    }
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

          <section className="space-y-3 border-t border-line pt-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-fg">CSS Snippets</h3>
                <p className="text-xs text-muted">
                  Ajustes pontuais aplicados após o tema ativo, salvos em{' '}
                  <code>.sefer/snippets/</code>.
                </p>
              </div>
              {onSaveSnippet && (
                <button
                  type="button"
                  onClick={() =>
                    setEditor({
                      mode: 'create',
                      name: '',
                      css: ':root,\nbody {\n  /* Suas variáveis ou regras CSS */\n}\n',
                    })
                  }
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-bg-alt px-2.5 py-1.5 text-xs font-medium text-fg hover:bg-hover"
                >
                  <Plus size={13} />
                  <span>Novo snippet</span>
                </button>
              )}
            </div>

            {editor && (
              <div className="space-y-2.5 rounded-lg border border-line bg-bg-alt p-3">
                <div className="space-y-1">
                  <label htmlFor="snippet-name" className="block text-xs font-medium text-muted">
                    Nome do snippet
                  </label>
                  <input
                    id="snippet-name"
                    type="text"
                    value={editor.name}
                    disabled={editor.mode === 'edit'}
                    placeholder="ex.: leitura-ampla"
                    onChange={(e) =>
                      setEditor((cur) => (cur ? { ...cur, name: e.target.value } : cur))
                    }
                    className="w-full rounded-md border border-line bg-bg px-2.5 py-1.5 text-sm text-fg disabled:opacity-60"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="snippet-css" className="block text-xs font-medium text-muted">
                    CSS do snippet
                  </label>
                  <textarea
                    id="snippet-css"
                    rows={5}
                    value={editor.css}
                    onChange={(e) =>
                      setEditor((cur) => (cur ? { ...cur, css: e.target.value } : cur))
                    }
                    className="w-full rounded-md border border-line bg-bg px-2.5 py-1.5 font-mono text-xs text-fg"
                  />
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditor(null)}
                    className="rounded-md border border-line px-3 py-1 text-xs text-muted hover:bg-hover hover:text-fg"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={savingSnippet || !editor.name.trim()}
                    onClick={() => void handleSubmitSnippet()}
                    className="rounded-md bg-accent px-3 py-1 text-xs font-medium text-bg disabled:opacity-50"
                  >
                    Salvar snippet
                  </button>
                </div>
              </div>
            )}

            {snippets.length === 0 ? (
              <p className="text-xs text-muted">Nenhum snippet encontrado em .sefer/snippets/.</p>
            ) : (
              <ul className="space-y-1.5" aria-label="Snippets disponíveis">
                {snippets.map((snippet) => {
                  const enabled = enabledSnippets.includes(snippet.name);
                  return (
                    <li
                      key={snippet.name}
                      className="flex items-center justify-between gap-2 rounded-lg border border-line bg-bg-alt px-3 py-2"
                    >
                      <label className="flex flex-1 cursor-pointer items-center gap-2.5 text-sm text-fg">
                        <input
                          type="checkbox"
                          aria-label={`Ativar snippet ${snippet.name}`}
                          checked={enabled}
                          onChange={(e) => onToggleSnippet?.(snippet.name, e.target.checked)}
                          className="h-4 w-4 accent-[var(--interactive-accent)]"
                        />
                        <span className="truncate font-medium">{snippet.name}</span>
                      </label>
                      <div className="flex items-center gap-1">
                        {onLoadSnippetCss && (
                          <button
                            type="button"
                            aria-label={`Editar snippet ${snippet.name}`}
                            title={`Editar snippet ${snippet.name}`}
                            onClick={() => void handleEditSnippet(snippet.name)}
                            className="rounded p-1 text-muted hover:bg-hover hover:text-fg"
                          >
                            <Pencil size={14} />
                          </button>
                        )}
                        {onDeleteSnippet && (
                          <button
                            type="button"
                            aria-label={`Excluir snippet ${snippet.name}`}
                            title={`Excluir snippet ${snippet.name}`}
                            onClick={() => onDeleteSnippet(snippet.name)}
                            className="rounded p-1 text-muted hover:bg-hover hover:text-danger"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {onLoadDailyTemplate && onSaveDailyTemplate && (
            <section className="space-y-3 border-t border-line pt-5">
              <div>
                <h3 className="text-sm font-semibold text-fg">Daily Notes</h3>
                <p className="text-xs text-muted">
                  Template usado ao criar novas notas diárias em{' '}
                  <code>.sefer/templates/daily.md</code>. Variáveis: <code>{'{{date}}'}</code>,{' '}
                  <code>{'{{date_long}}'}</code> e <code>{'{{events}}'}</code>.
                </p>
              </div>
              <div className="space-y-2">
                <label htmlFor="daily-template" className="sr-only">
                  Template da nota diária
                </label>
                <textarea
                  id="daily-template"
                  rows={6}
                  disabled={loadingDailyTemplate || savingDailyTemplate}
                  value={dailyTemplate}
                  onChange={(e) => setDailyTemplate(e.target.value)}
                  className="w-full rounded-md border border-line bg-bg px-2.5 py-1.5 font-mono text-xs text-fg disabled:opacity-60"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={loadingDailyTemplate || savingDailyTemplate || !dailyTemplateLoaded}
                    onClick={() => void handleSubmitDailyTemplate()}
                    className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-bg disabled:opacity-50"
                  >
                    {savingDailyTemplate ? 'Salvando…' : 'Salvar template'}
                  </button>
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
