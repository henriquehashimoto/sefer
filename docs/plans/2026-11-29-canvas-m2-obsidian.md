# Canvas M2: compatibilidade com o Obsidian

> **Para a IA:** execute tarefa por tarefa com TDD. Ao final: `pnpm check` e `pnpm e2e`, depois PARE para a aprovação do usuário.

**Objetivo:** hoje, nós `group`, `link` e `file` que não são `.md` aparecem como um `OtherCard` cinza (só se movem). Este plano os desenha e os torna editáveis, mantendo o arquivo compatível com o Obsidian.

**Contexto:** `toFlow` em `canvas/jsonCanvas.ts` roteia `raw.type` para `text`, `note` ou `other`. O original fica em `data.raw`, então campos que o Sefer não edita sobrevivem. Todo tipo novo entra em `FlowNode['type']`, em `NODE_TYPES` (`CanvasView.tsx`) e em `toFlow`.

---

### Tarefa 1: Grupos (`type: "group"`)

- O JSON Canvas **não tem relação de pai e filho**: o grupo só tem posição, tamanho, `label` e `color`. Os cards "de dentro" são os que caem geometricamente na área. Por isso **não** usar `parentId` do React Flow (ele converte posições para relativas e quebraria o arquivo).
- `GroupCard` em `cards.tsx`: moldura tracejada, rótulo no topo, cor pela cor do nó. Renderiza atrás dos outros (`zIndex: -1`) para não capturar cliques dos cards de dentro.
- Mover junto: em `onNodeDragStart` de um grupo, marcar como `selected` os nós totalmente dentro do retângulo; o React Flow já move todos os selecionados juntos.
- Criar: "Agrupar seleção" (2 ou mais cards) cria o grupo com a caixa envolvente + 20 px de margem; "Novo grupo" vazio no centro. Rótulo editável por duplo clique. Cor pelo `ColorPicker` do M1.
- `background` e `backgroundStyle` (imagem de fundo do Obsidian) ficam intocados em `raw`.
- **Testes:** função pura "nós dentro de um retângulo" (borda, parcial); `toFlow` marca tipo e zIndex; `fromFlow` preserva `background*`; agrupar dois cards gera a caixa esperada; e2e: arrastar o grupo move os de dentro e deixa os de fora.
- Redimensionar o grupo não captura nem solta cards (só o arrastar move). Documentar.

### Tarefa 2: Cards de link (`type: "link"`)

- **Segurança:** a URL vem do arquivo e pode ter sido escrita por outra ferramenta. `safeUrl(value): URL | null` aceita só `http:` e `https:`; `javascript:` e `data:` nunca abrem.
- `LinkCard`: host em destaque, URL completa abaixo; abre com `window.open(url, '_blank', 'noopener,noreferrer')`. URL inválida mostra "Endereço inválido" e não abre.
- "Adicionar link" com popover (input + Enter, valida com `safeUrl`). Colar uma URL no canvas (fora de campos de texto) cria o card. Duplo clique edita a URL.
- **Testes:** `safeUrl` rejeita `javascript:`, `data:`, vazio e lixo; clicar chama `window.open` com `noopener`.
- Buscar o título da página exigiria proxy no servidor (SSRF, limites, cache): fora do escopo; o card mostra só o host.

### Tarefa 3: Imagens e arquivos que não são `.md`

O plano mais pesado: hoje o servidor só lê e escreve `.md` e `.canvas` (`vault/paths.ts`, `vault/service.ts`).

- **Servidor:** `GET /api/vault-file?path=` valida o caminho como as notas, aceita só `png, jpg, jpeg, gif, webp` (**sem SVG**, que pode carregar script), devolve `Content-Type` correto, `X-Content-Type-Options: nosniff` e ETag pelo hash. `POST /api/attachments` recebe a imagem (limite de 10 MB), valida os **magic bytes** e grava em `Anexos/` com nome único, autenticado e com o mesmo rate limit das escritas. `GET /api/tree` continua sem listar imagens.
- **Cliente:** `uploadAttachment` e `attachmentUrl` em `api.ts`; `ImageCard` (`<img loading="lazy" alt>`, `object-fit: contain`); "Imagem não encontrada" no erro. Colar e soltar imagem no canvas fazem upload e criam o card; botão "Adicionar imagem".
- **Testes (servidor):** `../` no caminho, extensão fora da lista, SVG, arquivo acima do limite e conteúdo que não bate com a extensão falham com 4xx **sem gravar nada**; upload válido devolve os mesmos bytes. **Cliente:** `src` esperado e estado de erro. e2e: soltar um PNG cria o card e o arquivo.
- PDF e áudio ficam para depois. Anexos órfãos não são limpos (o vault é a fonte da verdade). Nada de `data/` ou `dev-vault/` em commit.

### Tarefa 4: Pontas da seta (`fromEnd` e `toEnd`)

- O formato define `fromEnd` e `toEnd` com `"none"` ou `"arrow"` (padrão: sem ponta na origem, seta no destino). `withDisplay` sempre desenha só `markerEnd`, então setas importadas com `toEnd: "none"` ou `fromEnd: "arrow"` aparecem **erradas hoje**; ler os dois campos corrige isso.
- `setEdgeRaw` aceita `{ fromEnd, toEnd }` e grava o campo só quando difere do padrão. Botões `→`, `↔` e `—` na barra da seta, com `aria-pressed`.
- **Linha tracejada não existe no JSON Canvas.** Um campo próprio ficaria só no Sefer e o Obsidian o ignora; fica de fora.
- **Testes:** round-trip preserva os campos; o padrão não grava; `↔` grava `fromEnd: "arrow"` e `toEnd: "arrow"`.

---

## Riscos

Tarefa 3 mexe em superfície de segurança (caminhos e conteúdo servido); revisar com atenção. Todas as tarefas precisam manter o round-trip de campos desconhecidos (`jsonCanvas.test.ts`).
