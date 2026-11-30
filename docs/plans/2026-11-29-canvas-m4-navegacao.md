# Canvas M4: navegação e canvas grandes

> **Para a IA:** execute tarefa por tarefa com TDD. Ao final: `pnpm check` e `pnpm e2e`, depois PARE para a aprovação do usuário.

**Objetivo:** não se perder em canvases com dezenas de cards: minimapa, grade e alinhamento, seleção por laço, zoom na seleção, viewport lembrado e busca dentro do canvas.

**Contexto:** `Board` usa `fitView` ao abrir e `<Controls showInteractive={false} />`, que **já tem os botões de zoom e "ajustar à tela"**. O minimapa foi deixado de fora na v1 (`2026-11-29-canvas-design.md`). Preferências de interface vão para `localStorage` com `try/catch`, porque ele pode lançar ou vir vazio.

---

### Tarefa 1: Minimapa

- `<MiniMap pannable zoomable />` do `@xyflow/react`, com `nodeColor` derivado da cor do nó (`colorOf`, do M1) e estilo com as variáveis de tema (testar claro e escuro).
- Botão para ligar e desligar, lembrado em `localStorage`. Escondido por padrão em telas estreitas (ver M5).
- **Testes:** o botão alterna e persiste; some quando o `localStorage` falha.

### Tarefa 2: Grade e alinhamento

- Botão "Grade" liga `snapToGrid` com `snapGrid={[20, 20]}`, lembrado em `localStorage`.
- `canvas/align.ts` (puro): alinhar esquerda, centro, direita, topo, meio e base, e distribuir na horizontal e na vertical, a partir dos retângulos selecionados. Barra de alinhamento visível com 2 ou mais cards (3 ou mais para distribuir).
- `// shortcut:` guias magnéticas durante o arrasto ficam de fora; o React Flow só tem exemplo, não componente. Reavaliar se a grade e o alinhamento não bastarem.
- **Testes:** funções puras com casos de 2, 3 e cards de tamanhos diferentes; a barra grava as posições novas.

### Tarefa 3: Seleção por laço

- Confirmar primeiro o comportamento atual: no React Flow, Shift + arrastar no fundo seleciona uma caixa (`selectionKeyCode`), e Shift/Ctrl + clique acumula. Cobrir isso com um e2e antes de mexer.
- Botão alternando "Mover" e "Selecionar" (`selectionOnDrag` + `panOnDrag={[1, 2]}`), para quem usa trackpad ou toque e não tem como segurar Shift.
- **Testes:** e2e do laço (Shift e modo Selecionar) e movimento em bloco; as posições salvas mudam todas pelo mesmo deslocamento.

### Tarefa 4: Zoom na seleção

- Atalhos do M1 (`useCanvasShortcuts`): `Shift+1` ajusta tudo, `Shift+2` ajusta a seleção com `fitView({ nodes: selecionados, padding: 0.2 })`. Botão "Ir para a seleção" na barra quando há seleção.
- O botão de "ajustar" já existente no `Controls` continua ajustando tudo.
- **Testes:** com seleção, o viewport muda para conter os nós; sem seleção, o atalho não faz nada.

### Tarefa 5: Guardar o viewport

- O JSON Canvas não tem viewport, e **não se grava no arquivo**. `localStorage` com a chave `sefer.canvas.viewport:<path>`, escrita em `onMoveEnd` (com debounce) e lida como `defaultViewport` no lugar de `fitView` quando existir. Tudo em `try/catch`.
- Renomear o canvas move a chave; apagar remove. Entradas órfãs são inofensivas.
- **Testes:** reabrir restaura posição e zoom; sem entrada, mantém o `fitView`; `localStorage` quebrado não derruba o canvas.

### Tarefa 6: Busca dentro do canvas

- Atalho `/` e botão "Buscar no canvas" abrem um campo com a lista de cards que casam: texto dos cards de texto, rótulo dos grupos, nome do arquivo dos cards de nota e host dos de link.
- Setas e Enter escolhem: seleciona o card e centraliza com `fitView({ nodes: [id], maxZoom: 1.2 })`. Não depende do título carregado do `NoteCard` (que só existe dentro do componente); busca pelo nome do arquivo.
- **Testes:** acentos e maiúsculas ignorados; sem resultado mostra "Nada encontrado"; Enter seleciona e centraliza.

---

## Riscos

Vários planos gravam preferências em `localStorage`: manter todas as chaves com o prefixo `sefer.canvas.` e leitura sempre protegida.
