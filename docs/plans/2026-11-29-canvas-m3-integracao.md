# Canvas M3: integração com o resto do Sefer

> **Para a IA:** execute tarefa por tarefa com TDD. Ao final: `pnpm check` e `pnpm e2e`, depois PARE para a aprovação do usuário.

**Objetivo:** tirar o canvas do isolamento: backlinks, grafo, busca, arrastar da árvore, wikilinks nos cards, cards de nota mais ricos e cards que acompanham a nota.

**Contexto:** o índice SQLite e o watcher só conhecem `.md` (`index/indexer.ts`, `index/watcher.ts`); o design da v1 deixou o canvas fora de propósito. O SQLite é só índice e **precisa ser reconstruível** a partir do vault: toda tabela nova entra na varredura completa. Renomear ou apagar nota já reescreve os canvas (`updatedCanvases`) e recarrega o canvas aberto.

---

### Tarefa 1: Canvas nos backlinks e no grafo

- `index/canvas.ts` (novo, puro): `extractCanvasRefs(content)` devolve os `file` `.md` dos nós; tolera JSON inválido (`[]`).
- Migração: tabela `canvas_refs(canvas_path, note_path)` com índice por `note_path`, preenchida na varredura e atualizada pelo watcher para `.canvas`. `PUT`, `DELETE` e `rename` de canvas e a renomeação de nota atualizam a tabela na mesma operação, sem esperar o watcher.
- `getBacklinks` inclui os canvas com `kind: 'canvas'` (sem trecho de contexto; `Backlink` em `api.ts` ganha o campo). `ContextPanel.tsx` ganha a seção "Em canvases" que abre o canvas.
- **Etapa 2 (só após aprovar a 1):** `GET /api/graph` devolve nós `kind: 'canvas'` e arestas canvas → nota, com filtro "Mostrar canvases" desligado por padrão em `GlobalGraphView.tsx` (mesmo padrão do filtro de notas de evento da F5).
- **Testes:** refs de nós `file`; ignora texto, link e não-`.md`; salvar, apagar e renomear canvas e renomear nota mantêm a tabela; reconstruir do zero dá o mesmo resultado; teste do caminho de upgrade da migração.

### Tarefa 2: Busca e seletor rápido acham canvases

Depende da tarefa 1 (parser e watcher).

- `extractCanvasText(content)` junta o `text` dos nós de texto, o `label` dos grupos e os rótulos das setas. Cada `.canvas` entra em `notes_fts` com o nome como `title`; `SearchHit` ganha `kind: 'canvas'`. Apagar e renomear refazem a linha FTS.
- `SearchPanel.tsx`: ícone de canvas e abrir ao clicar.
- `QuickSwitcher.tsx`: prop `includeCanvases` (padrão `false`). O seletor global liga; o seletor **de dentro do canvas não**, porque ele serve para adicionar um card de nota.
- **Testes:** achar uma palavra de um card; achar pelo nome; canvas apagado some; `includeCanvases` ligado e desligado (regressão do seletor de nota).

### Tarefa 3: Arrastar nota da árvore para o canvas

- `FileTree.tsx`: itens `.md` com `draggable` e `dataTransfer.setData('application/x-sefer-note', path)`.
- `CanvasView.tsx`: `onDragOver` (preventDefault) e `onDrop` no wrapper, criando `newNoteNode(path, screenToFlowPosition(...))` sob o ponteiro. Ignorar `.canvas` e dados desconhecidos. O mesmo gancho de `drop` serve ao upload de imagens do M2.
- **Testes:** soltar cria o card de nota; arrastar um canvas ou texto qualquer não cria; e2e do arrastar real.

### Tarefa 4: Wikilinks em cards de texto

- `MiniMarkdown.tsx` (46 linhas) hoje não trata links (já tem o comentário `shortcut`). Aceitar `[[nota]]`, `[[nota|apelido]]` e `[[nota#seção]]`, renderizando o rótulo como botão.
- **Reusar a regra de resolução de wikilinks do editor** (conferir `createWikiLinkSource` e o resolvedor em `@sefer/markdown`/`AppShell`) em vez de criar outra. Resolvido abre pelo `OpenNoteContext`; não resolvido aparece esmaecido.
- Wikilinks em cards passam a contar como referência no índice (`canvas_refs`, tarefa 1).
- **Testes:** os três formatos; texto com `[[` sem fechar não quebra; link não resolvido.

### Tarefa 5: Cards de nota mais ricos

- Hoje `NoteCard` mostra título e 220 caracteres (`previewOf` em `cards.tsx`).
- Mostrar o corpo com o `MiniMarkdown` limitado pela altura do card (`overflow-hidden` com degradê), de modo que redimensionar o card revela mais da nota. Truncar o corpo guardado em ~4 000 caracteres.
- **Edição dentro do card fica fora do escopo:** colidiria com o editor, o autosave e o `baseHash` das notas.
- **Testes:** corpo com markdown; nota enorme é truncada; nota sem título cai no nome do arquivo.

### Tarefa 6: Cards de nota sempre atualizados

- Hoje o `NoteCard` busca a nota uma vez por montagem. Renomear já recarrega o canvas, mas **editar ou apagar** uma nota com o canvas aberto deixa o card velho até remontar.
- `canvas/useNotePreview.ts`: cache por caminho compartilhado entre os cards (também para o desempenho do M5), invalidado quando a lista `notes` do `AppShell` muda para aquele arquivo (verificar se `NoteSummary` já carrega `mtime` ou hash; senão, adicionar).
- Nota apagada passa a "Nota não encontrada" sem recarregar; nota recriada volta ao normal.
- **Testes:** mudar a lista de `notes` refaz a busca só do card afetado; apagar mostra o aviso; dois cards da mesma nota fazem uma busca só.

---

## Riscos

Migração de banco em produção (testar o upgrade a partir do esquema atual). Canvas no grafo muda a densidade visual; por isso nasce desligado.
