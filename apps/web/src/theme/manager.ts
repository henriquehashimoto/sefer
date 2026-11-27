import type { ColorScheme } from '../api.ts';

export const THEME_CHANGE_EVENT = 'sefer:theme-change';

export function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function resolveColorScheme(
  mode: ColorScheme,
  systemPrefersDark = getSystemPrefersDark(),
): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode;
  return systemPrefersDark ? 'dark' : 'light';
}

export function notifyThemeChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT));
  }
}

export function applyColorScheme(
  mode: ColorScheme,
  systemPrefersDark = getSystemPrefersDark(),
): 'light' | 'dark' {
  const resolved = resolveColorScheme(mode, systemPrefersDark);
  const addClass = resolved === 'dark' ? 'theme-dark' : 'theme-light';
  const removeClass = resolved === 'dark' ? 'theme-light' : 'theme-dark';

  if (typeof document !== 'undefined') {
    document.documentElement.classList.remove(removeClass);
    document.documentElement.classList.add(addClass);
    document.documentElement.setAttribute('data-color-scheme', resolved);
    document.body?.classList.remove(removeClass);
    document.body?.classList.add(addClass);
  }

  notifyThemeChange();
  return resolved;
}

export function watchSystemColorScheme(onChange: (prefersDark: boolean) => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const listener = (event: MediaQueryListEvent) => onChange(event.matches);
  mq.addEventListener('change', listener);
  return () => mq.removeEventListener('change', listener);
}
