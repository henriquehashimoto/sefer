import { afterEach, expect, test, vi } from 'vitest';
import { dispatchShortcut, shortcutId } from './shortcuts.ts';

afterEach(() => {
  document.body.innerHTML = '';
});

const key = (init: KeyboardEventInit & { key: string }, target?: HTMLElement) => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  if (target) Object.defineProperty(event, 'target', { value: target });
  return event;
};

test('shortcutId normaliza letra, modificadores e teclas especiais', () => {
  expect(shortcutId(key({ key: 'T' }))).toBe('t');
  expect(shortcutId(key({ key: 'z', ctrlKey: true }))).toBe('mod+z');
  expect(shortcutId(key({ key: 'Z', metaKey: true, shiftKey: true }))).toBe('mod+shift+z');
  expect(shortcutId(key({ key: 'Escape' }))).toBe('escape');
  // '?' já pressupõe Shift no teclado: não vira "shift+?"
  expect(shortcutId(key({ key: '?', shiftKey: true }))).toBe('?');
  expect(shortcutId(key({ key: 't', altKey: true }))).toBeNull();
});

test('dispatchShortcut chama a ação e cancela o evento padrão', () => {
  const action = vi.fn();
  const event = key({ key: 't' });
  expect(dispatchShortcut(event, { t: action })).toBe(true);
  expect(action).toHaveBeenCalledOnce();
  expect(event.defaultPrevented).toBe(true);
});

test('dispatchShortcut ignora tecla sem ação', () => {
  const action = vi.fn();
  expect(dispatchShortcut(key({ key: 'x' }), { t: action })).toBe(false);
  expect(action).not.toHaveBeenCalled();
});

test.each(['input', 'textarea'])('dispatchShortcut ignora com o foco em %s', (tag) => {
  const field = document.body.appendChild(document.createElement(tag));
  const action = vi.fn();
  dispatchShortcut(key({ key: 't' }, field), { t: action });
  expect(action).not.toHaveBeenCalled();
});

test('dispatchShortcut ignora contenteditable e diálogo aberto', () => {
  const action = vi.fn();
  const editable = document.body.appendChild(document.createElement('div'));
  editable.setAttribute('contenteditable', 'true');
  // jsdom não calcula isContentEditable a partir do atributo
  Object.defineProperty(editable, 'isContentEditable', { value: true });
  dispatchShortcut(key({ key: 't' }, editable), { t: action });
  expect(action).not.toHaveBeenCalled();

  document.body.appendChild(document.createElement('div')).setAttribute('role', 'dialog');
  dispatchShortcut(key({ key: 't' }), { t: action });
  expect(action).not.toHaveBeenCalled();
});

test('ação que devolve false não consome a tecla (segue o comportamento do navegador)', () => {
  const event = key({ key: 'c', ctrlKey: true });
  expect(dispatchShortcut(event, { 'mod+c': () => false })).toBe(false);
  expect(event.defaultPrevented).toBe(false);
});
