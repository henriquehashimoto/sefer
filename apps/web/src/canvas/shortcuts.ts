import { useEffect, useRef } from 'react';

// Mapa "tecla -> ação": 't', 'escape', '?', 'mod+z', 'mod+shift+z'. `mod` é Ctrl ou Cmd.
// A ação devolve `false` para não consumir a tecla (ex.: Ctrl+C sem nada selecionado).
export type ShortcutMap = Record<string, () => unknown>;

export function shortcutId(e: KeyboardEvent): string | null {
  if (e.altKey) return null;
  const key = e.key.toLowerCase();
  const mod = e.ctrlKey || e.metaKey;
  // Em teclas que não são letra (como '?') o Shift já está implícito no próprio caractere.
  const shift = e.shiftKey && (mod || /^[a-z]$/.test(key) || key.length > 1);
  return [mod && 'mod', shift && 'shift', key].filter(Boolean).join('+');
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable;
}

export function dispatchShortcut(e: KeyboardEvent, map: ShortcutMap): boolean {
  if (isTyping(e.target) || document.querySelector('[role="dialog"]')) return false;
  const id = shortcutId(e);
  const action = id ? map[id] : undefined;
  if (!action) return false;
  if (action() === false) return false;
  e.preventDefault();
  return true;
}

// Um único ouvinte para o canvas; as ações sempre são as da última renderização.
export function useCanvasShortcuts(map: ShortcutMap) {
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => void dispatchShortcut(e, ref.current);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
