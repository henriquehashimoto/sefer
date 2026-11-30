# Canvas: desenho (JSON Canvas no vault)

Objetivo: desenhar fluxos e mapas de ideias no Sefer, com cards ligados por setas, no estilo do Obsidian Canvas.

## Decisões

- **Formato:** cada canvas é um arquivo `.canvas` no vault, no formato aberto [JSON Canvas](https://jsoncanvas.org) (`nodes` e `edges`). O vault segue como fonte da verdade, o arquivo é compatível com o Obsidian e o SQLite não indexa canvas.
- **Front-end:** `@xyflow/react` (React Flow), a única dependência nova. Ela cobre pan, zoom, arrastar, redimensionar e conectar. A regra de "sem dependência nova" do `AGENTS.md` foi aprovada como exceção aqui, porque refazer isso à mão custaria 600+ linhas com muitos casos de borda.
- **Escopo da v1:** cards de texto (markdown simples), cards de nota do vault e setas com rótulo e cor (1 a 6). Ficam fora: imagens, grupos, links, minimapa, e canvas no grafo ou nos backlinks. Desfazer/refazer, cor de card, duplicar e atalhos entraram depois (`2026-11-29-canvas-m1-edicao.md`).

## Servidor

- `GET` e `PUT /api/canvas?path=`, com o mesmo `baseHash` e `409` das notas. O `PUT` valida o JSON Canvas (campos desconhecidos são preservados) e devolve `404` se o arquivo não existe mais e o cliente mandou `baseHash`: salvar um canvas renomeado ou excluído não o recria no caminho antigo.
- `DELETE /api/canvas` (vai para `.trash`) e `POST /api/canvas/rename`.
- `GET /api/tree` lista `.canvas` junto com os `.md`; o watcher e o índice continuam só com `.md`.
- Renomear uma nota reescreve os nós `file` que apontam para ela em todos os canvas e devolve `updatedCanvases`.

## Cliente

- `canvas/jsonCanvas.ts` converte entre JSON Canvas e o estado do React Flow. Cada nó e aresta guarda o objeto original em `data.raw`, então campos que o Sefer não edita (cor de card, grupos, links, extras do Obsidian) sobrevivem a salvar. Nós de tipos não suportados aparecem como cartões simples que se movem sem perder dados.
- Autosave com debounce de 600 ms, comparando o JSON com o último gravado (selecionar ou dar zoom não grava). Conflito de `baseHash` abre o `ConflictModal` existente. Ao sair do canvas, o que estava no debounce é gravado na hora.
- Card de nota busca a nota para mostrar título e trecho; se a nota não existe mais, mostra "Nota não encontrada". Duplo clique abre a nota no editor.

## Limites conhecidos

- O markdown dos cards de texto cobre só título, lista, negrito, itálico e código (`MiniMarkdown`).
- Todos os encaixes das setas são do tipo `source` com `ConnectionMode.Loose`; o JSON Canvas ganha `fromSide` e `toSide` explícitos mesmo em setas que não os tinham.
- Se uma nota for renomeada enquanto um canvas que a usa está aberto, o canvas é recarregado; edições ainda no debounce nesse instante são descartadas pelo conflito.
- O `ConflictModal` fala em "nota" também para canvas.
- O histórico de desfazer/refazer (100 passos) vive só na tela aberta: é zerado ao recarregar, ao trocar de canvas e ao usar a versão do disco num conflito. Um gesto sem efeito no arquivo (como clicar num card) é pulado ao desfazer.
- Copiar e colar usa uma área de transferência do próprio app, compartilhada entre canvases na mesma sessão, mas não a do sistema: não passa para outras abas nem para o Obsidian. Ctrl+C só copia cards quando não há texto selecionado na página; Ctrl+V só age quando há cards copiados e desloca colagens seguidas no mesmo ponto para não empilhar. Fora disso valem os atalhos do navegador.
- Os atalhos de uma tecla (`T`, `N`, `?`, `Esc`) ficam desligados enquanto há um campo de texto em foco ou qualquer diálogo aberto.
- O estado do salvamento (Salvo, Não salvo, Salvando…, Conflito, Erro ao salvar) fica no cabeçalho. Depois de um erro, o canvas só regrava ao editar de novo ou ao clicar em "Tentar de novo"; selecionar e dar zoom não regravam.
- A interação de arrastar e ligar só é coberta pelo Playwright (`e2e/canvas.spec.ts`); o jsdom não calcula a posição dos encaixes.
