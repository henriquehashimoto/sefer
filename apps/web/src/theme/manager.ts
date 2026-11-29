import type { ColorScheme } from '../api.ts';

export const THEME_CHANGE_EVENT = 'sefer:theme-change';
export const THEME_STYLE_ID = 'sefer-custom-theme';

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

export function applyThemeCss(css: string | null): void {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById(THEME_STYLE_ID);
  if (css === null) {
    existing?.remove();
    notifyThemeChange();
    return;
  }

  let el = existing as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement('style');
    el.id = THEME_STYLE_ID;
    const firstSnippet = document.head.querySelector('style[data-sefer-snippet]');
    if (firstSnippet) {
      document.head.insertBefore(el, firstSnippet);
    } else {
      document.head.appendChild(el);
    }
  }
  el.textContent = css;
  notifyThemeChange();
}

export type SnippetStyleEntry = {
  name: string;
  css: string;
};

export function applySnippetStyles(entries: SnippetStyleEntry[]): void {
  if (typeof document === 'undefined') return;
  for (const el of document.head.querySelectorAll('style[data-sefer-snippet]')) {
    el.remove();
  }
  for (const entry of entries) {
    const style = document.createElement('style');
    style.setAttribute('data-sefer-snippet', entry.name);
    style.textContent = entry.css;
    document.head.appendChild(style);
  }
  notifyThemeChange();
}

export type GraphPalette = {
  nodeDefault: string;
  nodeUnresolved: string;
  nodeAccent: string;
  nodeEvent: string;
  nodeDim: string;
  edgeDefault: string;
  edgeHighlight: string;
  labelColor: string;
  labelBg: string;
};

export function readGraphPalette(
  target: Element = document.body ?? document.documentElement,
): GraphPalette {
  const style = getComputedStyle(target);
  const pick = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    nodeDefault: pick('--graph-node', pick('--text-muted', '#7a7368')),
    nodeUnresolved: pick('--graph-node-unresolved', pick('--text-faint', '#a1998c')),
    nodeAccent: pick('--graph-node-focused', pick('--interactive-accent', '#8c5a2b')),
    nodeEvent: pick('--graph-node-event', '#0f766e'),
    nodeDim: pick('--background-modifier-border', '#e2dccf'),
    edgeDefault: pick('--graph-line', pick('--background-modifier-border', '#e2dccf')),
    edgeHighlight: pick('--graph-node-focused', pick('--interactive-accent', '#8c5a2b')),
    labelColor: pick('--graph-text', pick('--text-normal', '#2a2723')),
    labelBg: pick('--background-secondary', '#f3efe6'),
  };
}

export function watchSystemColorScheme(onChange: (prefersDark: boolean) => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const listener = (event: MediaQueryListEvent) => onChange(event.matches);
  mq.addEventListener('change', listener);
  return () => mq.removeEventListener('change', listener);
}
