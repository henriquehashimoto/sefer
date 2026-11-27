# Sefer: guia para agentes

App web de notas no estilo Obsidian, com Google Agenda, hospedado numa VPS.
Design: docs/plans/2026-11-27-sefer-design.md. Planos por fase: docs/plans/.

## Comandos

- `pnpm dev`: servidor (8787) e web (5173, com proxy de /api)
- `pnpm check`: lint, typecheck e testes unitários. É obrigatório passar antes de cada commit.
- `pnpm e2e`: build da web + Playwright
- `pnpm sefer setup`: cria ou recria o usuário (senha + TOTP)
- `pnpm dev:vault`: cria ./dev-vault a partir de fixtures/vault

## Regras

- O Node 26 roda o TypeScript do servidor direto: imports com `.ts`, sem enum/namespace/parameter properties, `import type` para tipos.
- Os `.md` do vault são a fonte da verdade; o SQLite é só índice e pode ser recriado. O Google é a fonte da verdade dos eventos.
- Textos da interface em pt-BR; código, identificadores e commits em inglês (Conventional Commits).
- Todo comportamento novo vem com teste (Vitest; Playwright para fluxos de interface).
- Nunca commitar `.env`, `data/` ou `dev-vault/`.
- Nada de dependência nova sem necessidade clara; prefira a plataforma (`node:sqlite`, `node:crypto`).
- Cada fase termina com `pnpm check` e `pnpm e2e` passando e para para a aprovação do usuário.

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues (`henriquehashimoto/sefer`) via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five canonical labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` and `docs/adr/` at the repo root, created lazily). See `docs/agents/domain.md`.
