import { CompletionContext } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { expect, test } from 'vitest';
import { createTagSource, createWikiLinkSource } from './completions.ts';
import { buildMarkdownDecorations } from './livePreview.ts';

test('autocomplete de [[wikilinks]] filtra por título, caminho e alias e fecha colchetes', () => {
  const source = createWikiLinkSource(() => [
    { path: 'Bem-vindo.md', title: 'Bem-vindo', aliases: ['Início'], mtimeMs: 1 },
    { path: 'Projetos/Sefer.md', title: 'Sefer', aliases: [], mtimeMs: 2 },
  ]);

  const state = EditorState.create({ doc: 'Veja [[iní' });
  const ctx = new CompletionContext(state, state.doc.length, true);
  const res = source(ctx);
  expect(res?.options.map((o) => o.label)).toEqual(['Bem-vindo']);
  expect(res?.options[0]?.apply).toBe('Bem-vindo]]');

  // Quando já existe ]] após o cursor, não duplica ]]
  const stateClosed = EditorState.create({ doc: 'Veja [[sef]]' });
  const ctxClosed = new CompletionContext(stateClosed, 10, true);
  const resClosed = source(ctxClosed);
  expect(resClosed?.options[0]?.apply).toBe('Sefer');
});

test('autocomplete de #tags sugere tags existentes ordenadas', () => {
  const source = createTagSource(() => [
    { tag: 'sefer', count: 3 },
    { tag: 'dica', count: 1 },
  ]);
  const state = EditorState.create({ doc: 'Texto #se' });
  const res = source(new CompletionContext(state, state.doc.length, true));
  expect(res?.options.map((o) => o.label)).toEqual(['#sefer']);
});

test('live preview oculta marcadores H1-H6 e renderiza widget fora da linha ativa, mas mantém texto bruto na linha ativa', () => {
  const doc = ['# Título 1', '#### Título 4', '###### Título 6', 'Link [[Sefer]] e ![[Nota]]'].join(
    '\n',
  );
  const host = document.createElement('div');
  // Cursor na linha 4 (a linha do wikilink)
  const line4Pos = doc.lastIndexOf('Link');
  const view = new EditorView({
    state: EditorState.create({ doc, selection: { anchor: line4Pos } }),
    parent: host,
  });

  try {
    const decos = buildMarkdownDecorations(view, true);
    const collected: { from: number; to: number; spec: Record<string, unknown> }[] = [];
    decos.between(0, doc.length, (from, to, value) => {
      collected.push({ from, to, spec: value.spec as Record<string, unknown> });
    });

    // H1, H4 e H6 recebem classes de linha
    const classes = collected.map((c) => c.spec.class).filter(Boolean);
    expect(classes).toContain('cm-sefer-h1');
    expect(classes).toContain('cm-sefer-h4');
    expect(classes).toContain('cm-sefer-h6');

    // Na linha ativa (4), [[Sefer]] é mark bruto (sem widget), permitindo clique para editar
    const line4Decos = collected.filter((c) => c.from >= line4Pos);
    expect(line4Decos.some((c) => c.spec.widget)).toBe(false);
    expect(
      line4Decos.some(
        (c) =>
          (c.spec.attributes as Record<string, string> | undefined)?.['data-wikilink-target'] ===
          'Sefer',
      ),
    ).toBe(true);

    // Movendo cursor para a linha 1, a linha 4 passa a usar widgets clicáveis (wikilink + note embed)
    view.dispatch({ selection: { anchor: 0 } });
    const decosMoved = buildMarkdownDecorations(view, true);
    const widgetsOnLine4: unknown[] = [];
    decosMoved.between(line4Pos, doc.length, (_from, _to, value) => {
      if ((value.spec as Record<string, unknown>).widget) {
        widgetsOnLine4.push((value.spec as Record<string, unknown>).widget);
      }
    });
    expect(widgetsOnLine4).toHaveLength(2);
  } finally {
    view.destroy();
  }
});
