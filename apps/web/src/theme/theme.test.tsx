import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { SettingsModal } from '../components/SettingsModal.tsx';
import { applyColorScheme, applyThemeCss, THEME_CHANGE_EVENT, THEME_STYLE_ID } from './manager.ts';

afterEach(() => {
  cleanup();
  document.documentElement.classList.remove('theme-light', 'theme-dark');
  document.body.classList.remove('theme-light', 'theme-dark');
  document.documentElement.removeAttribute('data-color-scheme');
  document.getElementById(THEME_STYLE_ID)?.remove();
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
