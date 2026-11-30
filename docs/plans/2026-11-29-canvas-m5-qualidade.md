# Canvas M5: qualidade e acessibilidade

> **Para a IA:** execute tarefa por tarefa com TDD. Ao final: `pnpm check` e `pnpm e2e`, depois PARE para a aprovação do usuário.

**Objetivo:** usar o canvas com teclado e leitor de tela, no toque, sem perder trabalho em conflitos, com testes de interação e fôlego para canvases grandes.

---

### Tarefa 1: Teclado e leitor de tela

- Cards já são `<button>`, e o React Flow deixa os nós focáveis e move o nó focado com as setas (confirmar, `disableKeyboardA11y` está desligado por padrão). Falta criar uma seta sem mouse.
- Com um card selecionado, a tecla `L` ("ligar") abre uma lista dos outros cards do canvas (texto inicial, ou nome do arquivo para cards de nota). Enter cria a seta, com `fromSide` e `toSide` calculados pela posição relativa dos dois. Reaproveitar o padrão de lista de `QuickSwitcher`, ou generalizá-lo, em vez de criar outra lista.
- `aria-live` anunciando criar, apagar e ligar; foco visível nos cards e nas bolinhas de cor; `aria-label` nos botões novos.
- **Testes:** criar uma seta só com teclado; o foco volta ao card depois; verificação de foco visível no e2e.

### Tarefa 2: Mesclar conflitos

- Hoje o `ConflictModal` obriga a escolher um lado inteiro. A base da mesclagem é o último conteúdo sincronizado (`savedRef` no momento do 409), o local é `localContent` e o disco é `diskContent`.
- `canvas/merge.ts` (puro): `mergeCanvas(base, local, disk)` faz mesclagem de três vias por `id` de nó e de aresta. Mudou só de um lado: vale aquele lado. Mudou dos dois: vale o local (devolver a contagem de casos). Apagado de um lado e **modificado** do outro: manter o modificado. Setas cuja ponta sumiu são descartadas. Campos de topo e campos desconhecidos vêm do disco.
- `ConflictModal` ganha `onMerge` opcional, que só o canvas passa, mais o botão "Mesclar". Mostra o aviso "N cards mudaram nos dois lados; ficou a sua versão". Corrigir de passagem o texto "nota" no modal para canvas (limite já anotado no design).
- **Testes:** matriz de casos (só local, só disco, ambos no mesmo id, apagado × modificado, seta órfã); `ConflictModal` mostra "Mesclar" só quando recebe `onMerge`; e2e com dois contextos editando o mesmo canvas.

### Tarefa 3: Toque e mobile

- Encaixes pequenos demais para o dedo: no CSS, `@media (pointer: coarse)` aumenta `.react-flow__handle` para ~20 px e o `connectionRadius` sobe. A barra superior quebra linha (`flex-wrap`) e o editor da seta vira uma faixa inferior em tela estreita; minimapa escondido por padrão ali.
- Zoom por pinça já vem do React Flow (`zoomOnPinch`); confirmar. Criar card por duplo toque (M1, tarefa 4) e o modo Selecionar do M4 cobrem a falta de Shift.
- Antes de ajustar, verificar como o `AppShell` se comporta em telas estreitas: se o layout não é responsivo, isso vira pré-requisito e deve ser dito ao usuário.
- **Testes:** e2e com viewport de celular e `hasTouch` (criar card, ligar, pinça se viável); sem rolagem horizontal da página.

### Tarefa 4: Testes de interação

- `e2e/canvas.spec.ts` repete `authenticate`, `box` e `drag`. Extrair para `e2e/helpers.ts` e dividir em specs por assunto (`canvas-edit`, `canvas-groups`, `canvas-links`, `canvas-conflict`).
- Cobrir, conforme cada plano M1 a M4 for entregue: desfazer, duplicar, arrastar para criar, grupo, mesclagem e viewport lembrado.
- Manter a regra do projeto: o jsdom não calcula encaixes, então arrastar e ligar só no Playwright.

### Tarefa 5: Desempenho

**Medir antes de otimizar.** Suspeitas a confirmar:

- `NoteCard` faz um `fetchNote` por card a cada montagem (resolvido em parte pelo cache do M3, tarefa 6).
- O `useEffect` de `CanvasView.tsx` chama `fromFlow` (um `JSON.stringify` do canvas inteiro) a cada mudança de `nodes`, **inclusive a cada quadro de um arrasto**.
- `displayEdges` refaz todas as setas a cada render.

Passos:

1. Gerar um canvas sintético de 300 cards e 400 setas (script em `scripts/` ou helper de teste) e medir o tempo de arrasto e de abertura.
2. Mover a serialização para dentro do `setTimeout` (computar só quando o debounce dispara) ou ignorar enquanto `node.dragging` ou `resizing`. Cuidado: o `pendingRef` e a comparação com `savedRef` precisam continuar valendo para não regravar por seleção e zoom.
3. `React.memo` nos cards e `useMemo` por aresta em `withDisplay`; avaliar `onlyRenderVisibleElements`.
4. Registrar antes e depois no próprio plano; só manter a otimização com ganho medido.

- **Testes:** os testes existentes de autosave (debounce, sem gravar por seleção, gravar ao sair) devem continuar passando sem alteração.

---

## Riscos

A mesclagem (tarefa 2) mexe em perda de dados: priorizar a matriz de testes. Mudar o momento da serialização (tarefa 5) pode quebrar a gravação ao sair do canvas; conferir `pendingRef`.
