// Pilhas de desfazer e refazer. `push` guarda o estado de ANTES de cada gesto.
export function createHistory<T>(limit = 100) {
  let past: T[] = [];
  let future: T[] = [];

  // `same` descarta passos que não mudam nada (ex.: clique sem arrastar).
  function transition(
    from: T[],
    to: T[],
    current: T,
    same?: (a: T, b: T) => boolean,
  ): T | undefined {
    let target = from.pop();
    while (target !== undefined && same?.(target, current)) target = from.pop();
    if (target === undefined) return undefined;
    to.push(current);
    return target;
  }

  return {
    push(state: T) {
      past.push(state);
      if (past.length > limit) past.shift();
      future = [];
    },
    undo: (current: T, same?: (a: T, b: T) => boolean) => transition(past, future, current, same),
    redo: (current: T, same?: (a: T, b: T) => boolean) => transition(future, past, current, same),
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    clear() {
      past = [];
      future = [];
    },
  };
}
