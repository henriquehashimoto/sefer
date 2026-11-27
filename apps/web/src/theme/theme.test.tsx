import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { SettingsModal } from '../components/SettingsModal.tsx';
import {
  applyColorScheme,
  applySnippetStyles,
  applyThemeCss,
  readGraphPalette,
  THEME_CHANGE_EVENT,
  THEME_STYLE_ID,
} from './manager.ts';

afterEach(() => {
  cleanup();
  document.documentElement.classList.remove('theme-light', 'theme-dark');
  document.body.classList.remove('theme-light', 'theme-dark');
  document.documentElement.removeAttribute('data-color-scheme');
  document.getElementById(THEME_STYLE_ID)?.remove();
  for (const el of document.head.querySelectorAll('style[data-sefer-snippet]')) {
    el.remove();
  }
  vi.unstubAllGlobals();
});

test('applyColorScheme toggles Obsidian theme classes on root and body and notifies listeners', () => {
  const onChange = vi.fn();
  window.addEventListener(THEME_CHANGE_EVENT, onChange);

  const resolvedDark = applyColorScheme('dark', false);
  expect(resolvedDark).toBe('dark');
  expect(document.documentElement.classList.contains('theme-dark')).toBe(true);
  expect(document.documentElement.classList.contains('theme-light')).toBe(false);
  expect(document.body.classList.contains('theme-dark')).toBe(true);
  expect(document.documentElement.getAttribute('data-color-scheme')).toBe('dark');

  const resolvedLight = applyColorScheme('light', true);
  expect(resolvedLight).toBe('light');
  expect(document.documentElement.classList.contains('theme-light')).toBe(true);
  expect(document.documentElement.classList.contains('theme-dark')).toBe(false);
  expect(document.body.classList.contains('theme-light')).toBe(true);

  const resolvedSystem = applyColorScheme('system', true);
  expect(resolvedSystem).toBe('dark');
  expect(document.documentElement.classList.contains('theme-dark')).toBe(true);

  expect(onChange).toHaveBeenCalledTimes(3);
  window.removeEventListener(THEME_CHANGE_EVENT, onChange);
});

test('SettingsModal renders appearance modes, triggers change, and closes on Escape', async () => {
  const user = userEvent.setup();
  const onChangeColorScheme = vi.fn();
  const onClose = vi.fn();

  render(
    <SettingsModal
      open
      colorScheme="system"
      onChangeColorScheme={onChangeColorScheme}
      onClose={onClose}
    />,
  );

  expect(screen.getByRole('dialog', { name: 'Configurações' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Sistema' }).getAttribute('aria-pressed')).toBe('true');

  await user.click(screen.getByRole('button', { name: 'Escuro' }));
  expect(onChangeColorScheme).toHaveBeenCalledWith('dark');

  await user.keyboard('{Escape}');
  expect(onClose).toHaveBeenCalledOnce();
});

test('applyThemeCss injects, updates, and removes the custom theme style tag', () => {
  const onChange = vi.fn();
  window.addEventListener(THEME_CHANGE_EVENT, onChange);

  applyThemeCss(':root { --interactive-accent: #1e6b52; }');
  const styleEl = document.getElementById(THEME_STYLE_ID);
  expect(styleEl).toBeTruthy();
  expect(styleEl?.textContent).toContain('#1e6b52');

  applyThemeCss(null);
  expect(document.getElementById(THEME_STYLE_ID)).toBeNull();
  expect(onChange).toHaveBeenCalledTimes(2);
  window.removeEventListener(THEME_CHANGE_EVENT, onChange);
});

test('SettingsModal allows selecting and deleting custom themes', async () => {
  const user = userEvent.setup();
  const onSelectTheme = vi.fn();
  const onDeleteTheme = vi.fn();

  render(
    <SettingsModal
      open
      colorScheme="light"
      activeTheme="floresta"
      themes={[{ name: 'floresta', filename: 'floresta.css' }]}
      onChangeColorScheme={vi.fn()}
      onSelectTheme={onSelectTheme}
      onUploadTheme={vi.fn()}
      onDeleteTheme={onDeleteTheme}
      onClose={vi.fn()}
    />,
  );

  await user.click(screen.getByRole('button', { name: 'Sefer (Padrão)' }));
  expect(onSelectTheme).toHaveBeenCalledWith(null);

  await user.click(screen.getByRole('button', { name: 'floresta' }));
  expect(onSelectTheme).toHaveBeenCalledWith('floresta');

  await user.click(screen.getByRole('button', { name: 'Excluir tema floresta' }));
  expect(onDeleteTheme).toHaveBeenCalledWith('floresta');
});

test('applySnippetStyles appends snippets after active theme style in deterministic order', () => {
  applySnippetStyles([
    { name: 'a-first', css: ':root { --file-line-width: 54rem; }' },
    { name: 'b-second', css: ':root { --file-line-width: 60rem; }' },
  ]);
  // Applying theme AFTER snippets must still place theme BEFORE snippets
  applyThemeCss(':root { --file-line-width: 46rem; }');

  const headStyles = Array.from(document.head.querySelectorAll('style')).filter(
    (el) => el.id === THEME_STYLE_ID || el.hasAttribute('data-sefer-snippet'),
  );
  expect(headStyles.map((el) => el.id || el.getAttribute('data-sefer-snippet'))).toEqual([
    THEME_STYLE_ID,
    'a-first',
    'b-second',
  ]);

  applySnippetStyles([{ name: 'b-second', css: ':root { --file-line-width: 62rem; }' }]);
  const remaining = Array.from(document.head.querySelectorAll('style[data-sefer-snippet]'));
  expect(remaining.map((el) => el.getAttribute('data-sefer-snippet'))).toEqual(['b-second']);
  expect(remaining[0]?.textContent).toContain('62rem');
});

test('SettingsModal toggles, creates, edits, and deletes CSS snippets', async () => {
  const user = userEvent.setup();
  const onToggleSnippet = vi.fn();
  const onSaveSnippet = vi.fn().mockResolvedValue(undefined);
  const onLoadSnippetCss = vi.fn().mockResolvedValue(':root { --file-line-width: 58rem; }');
  const onDeleteSnippet = vi.fn();

  render(
    <SettingsModal
      open
      colorScheme="light"
      snippets={[{ name: 'leitura-ampla', filename: 'leitura-ampla.css' }]}
      enabledSnippets={[]}
      onChangeColorScheme={vi.fn()}
      onToggleSnippet={onToggleSnippet}
      onSaveSnippet={onSaveSnippet}
      onLoadSnippetCss={onLoadSnippetCss}
      onDeleteSnippet={onDeleteSnippet}
      onClose={vi.fn()}
    />,
  );

  await user.click(screen.getByLabelText('Ativar snippet leitura-ampla'));
  expect(onToggleSnippet).toHaveBeenCalledWith('leitura-ampla', true);

  // Create new snippet
  await user.click(screen.getByRole('button', { name: 'Novo snippet' }));
  await user.type(screen.getByLabelText('Nome do snippet'), 'fonte-maior');
  const cssField = screen.getByLabelText('CSS do snippet');
  await user.clear(cssField);
  await user.type(cssField, ':root {{ --font-text-size: 1.2rem; }');
  await user.click(screen.getByRole('button', { name: 'Salvar snippet' }));
  expect(onSaveSnippet).toHaveBeenCalledWith(
    'fonte-maior',
    ':root { --font-text-size: 1.2rem; }',
    true,
  );

  // Edit existing snippet (isNew = false so disabled snippet stays disabled)
  await user.click(screen.getByRole('button', { name: 'Editar snippet leitura-ampla' }));
  expect(onLoadSnippetCss).toHaveBeenCalledWith('leitura-ampla');
  expect(await screen.findByDisplayValue(':root { --file-line-width: 58rem; }')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Salvar snippet' }));
  expect(onSaveSnippet).toHaveBeenLastCalledWith(
    'leitura-ampla',
    ':root { --file-line-width: 58rem; }',
    false,
  );

  // Delete snippet
  await user.click(screen.getByRole('button', { name: 'Excluir snippet leitura-ampla' }));
  expect(onDeleteSnippet).toHaveBeenCalledWith('leitura-ampla');
});

test('SettingsModal imports valid .css theme files and rejects non-.css files', async () => {
  const onUploadTheme = vi.fn();
  const onInvalidThemeFile = vi.fn();

  render(
    <SettingsModal
      open
      colorScheme="light"
      onChangeColorScheme={vi.fn()}
      onUploadTheme={onUploadTheme}
      onInvalidThemeFile={onInvalidThemeFile}
      onClose={vi.fn()}
    />,
  );

  const fileInput = screen.getByLabelText('Importar arquivo de tema CSS');
  const badFile = new File(['alert(1)'], 'evil.js', { type: 'text/javascript' });
  fireEvent.change(fileInput, { target: { files: [badFile] } });
  await waitFor(() => expect(onInvalidThemeFile).toHaveBeenCalledOnce());
  expect(onUploadTheme).not.toHaveBeenCalled();

  const goodFile = new File([':root { --interactive-accent: #7c3aed; }'], 'violeta.css', {
    type: 'text/css',
  });
  fireEvent.change(fileInput, { target: { files: [goodFile] } });
  await waitFor(() =>
    expect(onUploadTheme).toHaveBeenCalledWith(
      'violeta',
      ':root { --interactive-accent: #7c3aed; }',
    ),
  );
});

test('readGraphPalette picks updated CSS variables from body when theme changes', () => {
  document.body.style.setProperty('--interactive-accent', '#2d6a4f');
  document.body.style.setProperty('--text-normal', '#1b2a22');
  const palette = readGraphPalette();
  expect(palette.nodeAccent).toBe('#2d6a4f');
  expect(palette.labelColor).toBe('#1b2a22');
  document.body.style.removeProperty('--interactive-accent');
  document.body.style.removeProperty('--text-normal');
});
