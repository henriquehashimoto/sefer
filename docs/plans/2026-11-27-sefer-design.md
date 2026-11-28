# Sefer — Design

Data: 2026-11-27
Status: aprovado

## Objetivo

App web de gestão de conhecimento pessoal no estilo Obsidian, hospedado numa VPS própria, com:

- Arquivos `.md` como fundação (o vault é uma pasta de Markdown puro)
- Aparência do Markdown customizável por temas, como no Obsidian
- Grafo de notas igual ao do Obsidian
- Integração direta com o Google Agenda via OAuth (leitura e escrita) e uma seção de calendário integrada às notas

## Decisões

| Decisão | Escolha | Motivo |
|---|---|---|
| Forma do app | App web servido pela VPS (acesso via navegador) | O usuário quase sempre tem internet; um só código, acesso de qualquer dispositivo, OAuth fica no servidor |
| Arquivos locais | Opcional, via Syncthing ou git entre o Mac e a VPS | Arquivos à mão sem escrever código de sincronização |
| Evolução futura | PWA e app desktop (Tauri) reaproveitando o mesmo frontend | Caminho para uso offline, se necessário |
| Integração com o Google Agenda | Edição completa (criar, editar, mover, excluir), mais nota por evento e daily notes | Pedido do usuário |
| Criação de eventos (v1) | Pela interface do calendário (clicar, arrastar, redimensionar) | Bibliotecas prontas; a sintaxe `@data` nas notas fica para depois |
| Stack | TypeScript em tudo | Código escrito 100% por IA: bibliotecas populares, uma linguagem só, parser compartilhado entre cliente e servidor |
| Hardware | VPS com 1 vCPU, 4 GB de RAM e 50 GB de SSD | Consumo estimado de 0,5 a 0,8 GB de RAM para um usuário |

## Decisões detalhadas (sessão de grilling, 2026-11-27)

### Produto

- **Vault:** começa do zero, sem migração.
- **Compatibilidade com o Obsidian nos dois sentidos:** `[[nota|apelido]]`, `[[nota#título]]`, embeds `![[imagem.png]]` e `![[nota]]`, callouts `> [!note]`, `aliases:` no frontmatter. O mesmo vault abre no Obsidian sem quebrar.
- **Editor:** live preview no estilo Obsidian, entregue em duas etapas na F1 (primeiro modo fonte estilizado, depois a ocultação da sintaxe fora da linha do cursor).
- **Salvamento:** automático, cerca de 1 s depois de parar de digitar, com indicador de "salvo / salvando / conflito".
- **Interface:** só em pt-BR, sem i18n.
- **Layout:** no estilo Obsidian. Barra de ícones (Notas, Busca, Grafo, Calendário) + árvore de arquivos + editor + painel direito recolhível (backlinks, grafo local, mini calendário). O calendário abre como visão em tela cheia.
- **Navegação:** uma nota por vez, com voltar/avançar e quick switcher (`Cmd+O`). Sem abas nem splits na v1.
- **Celular:** layout responsivo básico (barra lateral recolhível, editor em tela cheia).
- **Exclusão:** notas excluídas vão para `.trash/` no vault.
- **Tema padrão:** identidade própria, focado em leitura longa, com modo claro e escuro. Usa os mesmos nomes de variáveis CSS do Obsidian.
- **Google:** uma única conta conectada na v1, com todas as agendas dela. O modelo de dados guarda o `accountId` para suportar várias contas no futuro.
- **Daily notes:** `Daily/AAAA-MM-DD.md`, criadas a partir de `.sefer/templates/daily.md`. Os eventos do dia entram como texto estático no momento da criação.
- **Nome:** Sefer (repositório, interface, pasta `.sefer/`).

### Infra e processo

- **VPS:** Hostinger KVM 1 (1 vCPU, 4 GB, 50 GB), com template Ubuntu 24.04 LTS limpo (sem painel). Ainda não contratada: o deploy é o último passo da F0.
- **Provisionamento:** script versionado no repositório (Docker, firewall ufw, usuário `deploy`, hardening do SSH).
- **SSH:** só por chave; login por senha e login de root desativados; usuário `deploy` exclusivo para a CI.
- **Domínio:** domínio próprio (Hostinger ou Registro.br) com subdomínio, ex.: `notas.seudominio.com`. Exigido pelo Caddy (HTTPS) e pelo OAuth em produção.
- **Deploy:** Docker Compose na VPS (app + Caddy). Desenvolvimento nativo no Mac (sem Docker local).
- **Exposição:** internet pública, protegida por login + TOTP + rate limit.
- **Usuário:** criado via CLI (`pnpm sefer setup`), que pede a senha e mostra o QR code do TOTP. Não existe tela de cadastro.
- **Código:** repositório privado `sefer` no GitHub. O GitHub Actions roda lint, typecheck e testes a cada push e faz deploy via SSH a cada merge na `main`.
- **Backup do vault:** commit automático a cada 15 min (se houver mudanças) com push para o repositório privado `sefer-vault`.
- **Vault de desenvolvimento:** `./dev-vault/` (no `.gitignore`), criado a partir de `fixtures/vault/` (que também é usado nos testes).
- **Google Cloud:** o projeto e o cliente OAuth são criados no início da F4, com um passo a passo guiado.
- **Ritmo:** a IA executa uma fase inteira com os testes passando e para no fim de cada uma para o usuário testar e aprovar.
- **Ambiente local:** Node 26 e Homebrew instalados. pnpm e gh serão instalados.

## Stack

- **Monorepo:** pnpm workspaces
  - `apps/web`: frontend
  - `apps/server`: backend
  - `packages/markdown`: parser compartilhado (links, tags, frontmatter)
- **Frontend:** React + Vite, CodeMirror 6 (editor com live preview), FullCalendar (calendário), Sigma.js + graphology (grafo em WebGL), Tailwind CSS
- **Backend:** Node 26 rodando TypeScript direto (type stripping, sem etapa de build), Hono, `node:sqlite` nativo (FTS5 confirmado, sem dependência nativa), chokidar (watcher do vault), `fetch` direto nas APIs REST do Google (sem `googleapis`, decidido na F4), argon2 (`@node-rs/argon2`), TOTP próprio sobre `node:crypto` (validado com os vetores da RFC 6238)
- **Lint/format:** Biome
- **Parser Markdown:** remark/unified, com plugins para `[[wikilinks]]`, `#tags` e frontmatter
- **Infra:** Caddy (HTTPS automático) na frente do backend, Docker Compose, backup do vault via git push para um repositório privado

## Arquitetura

```
Navegador                         VPS
┌─────────────────────┐  HTTPS   ┌──────────────────────────────────┐
│ React SPA           │ ◄──────► │ Caddy → Hono API                 │
│  ├ Editor (CM6)     │          │  ├ VaultService   → /vault/*.md  │
│  ├ Grafo (Sigma)    │          │  ├ Indexer        → SQLite       │
│  ├ Calendário (FC)  │          │  │   (links, tags, busca FTS5)   │
│  └ Temas (CSS vars) │          │  ├ Watcher (chokidar)            │
└─────────────────────┘          │  └ CalendarService → Google API  │
                                 └──────────────────────────────────┘
Mac (opcional): ~/vault ◄── Syncthing/git ──► /vault
```

### Princípios

- **Os `.md` são a fonte da verdade.** O SQLite é só um índice derivado: pode ser apagado e reconstruído a qualquer momento.
- **O Google é a fonte da verdade dos eventos.** As notas só guardam a referência (`event: <eventId>` no frontmatter).
- **Mudanças feitas fora do app** (Syncthing, git, edição direta) são detectadas pelo watcher, que reindexa.
- **Configurações e temas** ficam no vault, em `.sefer/` (equivalente ao `.obsidian/`), para entrar no backup junto com as notas.

### Componentes do backend

- **VaultService:** lê, grava, renomeia e exclui arquivos; impede path traversal; ao renomear, atualiza os `[[links]]` que apontam para o arquivo.
- **Indexer:** usa `packages/markdown` para extrair links, tags, frontmatter e títulos; mantém as tabelas `notes`, `links`, `tags` e `notes_fts`; resolve links por nome de arquivo, como o Obsidian.
- **Watcher:** observa `/vault` e reindexa incrementalmente.
- **CalendarService:** cuida do OAuth, lista agendas e eventos e faz o CRUD; guarda em cache a última janela de eventos consultada.
- **AuthService:** login de usuário único, com senha (argon2) + TOTP e sessão em cookie httpOnly/secure.

### API (esboço)

- `GET /api/tree`, `GET/PUT/DELETE /api/notes/*path`, `POST /api/notes/rename`
- `GET /api/search?q=`, `GET /api/backlinks/*path`, `GET /api/graph`
- `GET /api/themes`, `GET /api/settings`, `PUT /api/settings`
- `GET /api/calendar/calendars`, `GET /api/calendar/events?from&to`, `POST/PATCH/DELETE /api/calendar/events/:id`
- `POST /api/calendar/events/:id/note` (cria ou abre a nota ligada ao evento)
- `GET /api/daily/:date` (cria ou abre a daily note)
- `GET /auth/google`, `GET /auth/google/callback`, `POST /auth/login`, `POST /auth/logout`

## Funcionalidades da v1

| Área | Escopo |
|---|---|
| Notas | Árvore de pastas, editor com live preview, `[[wikilinks]]` com autocomplete, `#tags`, backlinks, busca full-text, frontmatter YAML, imagens coladas (salvas em `attachments/`) |
| Grafo | Grafo global e grafo local da nota aberta, filtros por tag e pasta, cores por grupo, clique abre a nota |
| Temas | CSS em `.sefer/themes/*.css`, variáveis com nomes próximos aos do Obsidian (`--background-primary`, `--text-normal`, etc.), modo claro/escuro, CSS snippets |
| Calendário | OAuth do Google; visões de mês, semana e dia; criar, arrastar, redimensionar e excluir eventos; mostrar e ocultar agendas |
| Eventos ↔ Notas | Abrir ou criar a nota de um evento (com `event:` no frontmatter); daily note por dia (`Daily/AAAA-MM-DD.md`) com a lista de eventos do dia; notas ligadas aparecem no grafo |

### Fora da v1

- Sintaxe `@amanhã 15h` nas notas para criar eventos
- PWA instalável e cache offline
- App desktop com Tauri
- Plugins de terceiros e IA/embeddings

## Google OAuth

- Escopos: `calendar.events` e `calendar.readonly` (este para listar as agendas)
- O app OAuth deve ser publicado como **"In production"**, sem verificação. Em modo "Testing", o refresh token expira em 7 dias. No primeiro login, o Google mostra uma vez a tela de "app não verificado".
- Os tokens são criptografados em disco com AES-256-GCM; a chave vem de variável de ambiente.

## Tratamento de erros

- **Conflito ao salvar:** o cliente envia o hash da versão que abriu. Se o arquivo mudou, o servidor responde 409 com o conteúdo atual, e a interface mostra as duas versões para o usuário escolher ou mesclar.
- **Token do Google revogado ou expirado:** aparece um aviso com "reconectar"; o resto do app continua funcionando.
- **Google fora do ar:** o calendário mostra o cache marcado como desatualizado; escritas falham com uma mensagem clara (sem fila offline na v1).
- **Índice corrompido:** o índice é reconstruído na inicialização (`--reindex`).

## Segurança

- Somente HTTPS (Caddy), cookies `Secure`/`HttpOnly`/`SameSite=Lax`, proteção CSRF nas rotas que alteram dados
- Rate limit no login, TOTP obrigatório
- VaultService impede o acesso a qualquer caminho fora de `/vault`
- O HTML do Markdown renderizado é sanitizado
- Segredos ficam em `.env`, que nunca é commitado

## Testes

- **Vitest:** parser (links, tags, frontmatter), indexer, resolução de links, renomeação com atualização de links, conflito por hash, mapeamento evento ↔ nota, criptografia dos tokens
- **Playwright E2E:** login, criar e editar nota, link aparecendo nos backlinks e no grafo, troca de tema, CRUD de eventos com a API do Google mockada
- **Regra:** nenhuma fase é concluída sem lint, typecheck e testes passando. Essa regra é documentada no `AGENTS.md`.

## Fases

| Fase | Entrega |
|---|---|
| F0 Base | Monorepo, lint/typecheck/testes, login com TOTP, deploy na VPS com Caddy, backup do vault via git |
| F1 Notas | Árvore de arquivos, editor CM6 com live preview, wikilinks, autocomplete, backlinks, busca, watcher |
| F2 Grafo | Grafo global e local com filtros |
| F3 Temas | Sistema de temas e snippets, claro/escuro, um tema padrão bem acabado |
| F4 Agenda | OAuth do Google, visões do calendário, CRUD de eventos |
| F4.5 Agenda do dia | Visão diária do calendário numa aba do painel direito, com navegação entre dias, criação e edição de eventos |
| F5 Ligações | Nota por evento, daily notes, notas de evento no grafo, mini calendário no painel direito (clicar num dia abre a daily note) |
| Depois | Sintaxe `@data`, PWA, Tauri |

Cada fase entrega algo usável. A partir da F1, o app já substitui o Obsidian nas notas do dia a dia.
