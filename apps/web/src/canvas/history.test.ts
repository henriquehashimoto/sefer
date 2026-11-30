import { expect, test } from 'vitest';
import { createHistory } from './history.ts';

test('desfaz e refaz na ordem inversa, devolvendo o estado anterior ou seguinte', () => {
  const h = createHistory<string>();
  h.push('a');
  h.push('b');
  expect(h.undo('c')).toBe('b');
  expect(h.undo('b')).toBe('a');
  expect(h.undo('a')).toBeUndefined();
  expect(h.redo('a')).toBe('b');
  expect(h.redo('b')).toBe('c');
  expect(h.redo('c')).toBeUndefined();
});

test('um passo novo depois de desfazer descarta o que podia ser refeito', () => {
  const h = createHistory<string>();
  h.push('a');
  h.undo('b');
  expect(h.canRedo()).toBe(true);
  h.push('x');
  expect(h.canRedo()).toBe(false);
});

test('guarda no máximo 100 passos, descartando os mais antigos', () => {
  const h = createHistory<number>();
  for (let i = 0; i < 105; i++) h.push(i);
  let steps = 0;
  let last: number | undefined;
  for (let cur = 999, prev = h.undo(cur); prev !== undefined; prev = h.undo(cur)) {
    last = cur = prev;
    steps++;
  }
  expect(steps).toBe(100);
  expect(last).toBe(5);
});

test('desfazer pula passos que não mudam nada em relação ao estado atual', () => {
  const h = createHistory<string>();
  h.push('a');
  h.push('b');
  h.push('b'); // ex.: clique sem arrastar
  expect(h.undo('b', (x, y) => x === y)).toBe('a');
  expect(h.canUndo()).toBe(false);
});

test('clear esvazia as duas pilhas', () => {
  const h = createHistory<string>();
  h.push('a');
  h.undo('b');
  h.clear();
  expect(h.canUndo()).toBe(false);
  expect(h.canRedo()).toBe(false);
});
