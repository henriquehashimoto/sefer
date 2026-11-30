# Canvas M1: edição rápida (alto impacto, baixo esforço)

> **Para a IA:** execute tarefa por tarefa com TDD (Vitest; Playwright para arrastar e ligar, que o jsdom não cobre). Ao final: `pnpm check` e `pnpm e2e`, depois PARE para a aprovação do usuário.

**Objetivo:** tornar a edição do canvas segura e rápida: desfazer, cor de card, duplicar, criar por duplo clique, atalhos, estado do salvamento e seta que cria card.

**Contexto:** `Board` em `canvas/CanvasView.tsx` guarda `nodes` e `edges` e grava sozinho a cada mudança (debounce de 600 ms). Cada nó e aresta guarda o original em `data.raw`, então qualquer campo novo precisa passar por `raw` para sobreviver ao salvar e ao Obsidian. Design de referência: [2026-11-29-canvas-design.md](./2026-11-29-canvas-design.md).

---

### Tarefa 1: Desfazer e refazer

- Criar `canvas/history.ts` (puro): pilhas `past`/`future` de `{ nodes, edges }`, limite de 100, `push`, `undo`, `redo`. Um push novo depois de undo zera o `future`.
- Empurrar o snapshot **antes** de cada gesto, não a cada movimento: `onNodeDragStart`, `onConnect`, `onNodesDelete`, `onEdgesDelete`, `addCard`, início do resize, blur do card de texto, cada mudança de cor/rótulo de seta (digitação do rótulo conta como um passo).
- Ctrl/Cmd+Z desfaz, Ctrl+Shift+Z ou Ctrl+Y refaz. Ignorar com o foco em `input` ou `textarea`. Limpar a seleção ao restaurar. Esvaziar o histórico em `loadDisk`. Botões desfazer e refazer na barra.
- O autosave já reage a `nodes` e `edges`, então restaurar grava sozinho.
- **Testes:** `history.test.ts` (push, undo, redo, limite, `future` zerado); `CanvasView.test.tsx` (criar, Ctrl+Z, Ctrl+Shift+Z; foco em textarea não dispara); e2e: arrastar, desfazer, conferir a posição no arquivo.

### Tarefa 2: Cor nos cards

- Extrair as bolinhas de cor da barra da seta para `canvas/ColorPicker.tsx` e reusar nela e no card.
- `jsonCanvas.ts`: `setNodeRaw(node, { color })` espelhando `setEdgeRaw` (vazio remove o campo) e `colorOf(raw)`, que resolve `"1"` a `"6"` ou hex (o formato aceita os dois; hex é exibido e preservado, mas não oferecido no seletor).
- `cards.tsx`: aplicar `borderColor` e fundo translúcido (`color-mix`) na constante `CARD`, nos três tipos de card. Com vários cards selecionados, aplicar a todos.
- **Testes:** `setNodeRaw` grava e remove; hex e `1..6` resolvem; round-trip preserva campos desconhecidos; `CanvasView.test.tsx` grava `color: "4"`. Validar contraste nos temas claro e escuro.

### Tarefa 3: Duplicar, copiar e colar

- `jsonCanvas.ts`: `cloneSelection(nodes, edges, offset)` gera ids novos, remapeia `fromNode`/`toNode`, soma 24 px e deixa os clones selecionados. Setas com só uma ponta dentro da seleção são descartadas (`fromFlow` já recusa seta sem as duas pontas).
- Ctrl/Cmd+D duplica; Ctrl+C guarda a seleção numa variável de módulo (funciona entre canvases na mesma sessão, sem `navigator.clipboard`); Ctrl+V cola no centro visível.
- **Testes:** ids novos, setas internas remapeadas, seta com ponta fora descartada, campos extras do `raw` preservados; Ctrl+D gera dois nós com ids diferentes.

### Tarefa 4: Criar card com duplo clique no fundo

- `zoomOnDoubleClick={false}` (o zoom continua nos botões e na roda).
- `onDoubleClick` do wrapper cria o card só quando o alvo tem a classe `react-flow__pane`, com `screenToFlowPosition({ x: clientX, y: clientY })`.
- O card nasce editando: `data.editing?: boolean` em `FlowNode`, estado de UI que **não** entra em `raw`, lido por `TextCard` como valor inicial de `editing`. O botão "Novo card de texto" usa a mesma rotina.
- **Testes:** duplo clique no fundo cria e foca a textarea; dentro de um card não cria; e2e confere a posição sob o ponteiro.

### Tarefa 5: Atalhos de teclado

- `canvas/useCanvasShortcuts.ts`: um único `keydown` no wrapper com um mapa `tecla → ação`. Ignora `input`, `textarea` e `contenteditable`. As tarefas 1 e 3 registram seus Ctrl+tecla ali, sem listeners próprios.
- `T` novo texto, `N` adicionar nota, `Esc` limpa a seleção e fecha seletor e editores, `?` abre a lista de atalhos (popover com texto pt-BR). Colocar a tecla no `title` dos botões.
- Conferir antes que `T` e `N` não colidem com atalhos do `AppShell`.
- **Testes:** `T` cria, `N` abre o seletor, nada age com a textarea focada.

### Tarefa 6: Indicador de salvamento

- Trocar `saveError` por `status: 'saved' | 'dirty' | 'saving' | 'error'`: `dirty` quando o conteúdo difere de `savedRef`; `saving` ao iniciar `write`; `saved` ao terminar sem pendência nova; `error` em falha que não seja 409 (o 409 segue abrindo o `ConflictModal`).
- Mostrar no cabeçalho ("Não salvo", "Salvando…", "Salvo", "Erro ao salvar" com "Tentar de novo"), com `aria-live="polite"`. Avisar no `beforeunload` com `dirty` ou `saving`.
- **Testes:** timers falsos (editar, "Não salvo", 600 ms, "Salvando…", "Salvo"); falha do `saveCanvas` mostra erro e o retry grava; selecionar e dar zoom não muda o status.

### Tarefa 7: Soltar a seta no vazio cria um card

- `onConnectEnd(event, connectionState)`: se `isValid` é falso e há `fromNode`/`fromHandle`, criar um card de texto no ponteiro (mouse ou toque), já editando (tarefa 4), com a seta ligada.
- `jsonCanvas.ts`: `oppositeSide(side)`; o card nasce do lado da seta e a aresta grava `fromSide` e `toSide`. Card e seta entram como um único gesto no histórico.
- **Testes:** `oppositeSide` e a seta criada (unitário); e2e arrastando do encaixe direito para o vazio e conferindo um novo nó e uma aresta no arquivo. Decidir no e2e se soltar sobre o corpo de outro card liga ao lado mais próximo (sugestão: sim).

---

## Fora do escopo

Histórico persistente entre aberturas, atalhos configuráveis, colar entre abas ou de e para o Obsidian.

## Riscos

Snapshots inteiros de `nodes` são baratos até algumas centenas de cards; medir no plano M5 (tarefa de desempenho).
