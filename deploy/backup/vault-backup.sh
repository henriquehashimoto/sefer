#!/usr/bin/env bash
# Commita as mudanças do vault e envia para o remoto (se houver).
# Uso: vault-backup.sh <pasta_do_vault>
set -euo pipefail

VAULT_DIR="${1:?uso: vault-backup.sh <pasta_do_vault>}"
GIT=(git -c safe.directory="$VAULT_DIR" -C "$VAULT_DIR")

[ -d "$VAULT_DIR/.git" ] || { echo "vault sem repositório git: $VAULT_DIR" >&2; exit 1; }

"${GIT[@]}" add -A
if "${GIT[@]}" diff --cached --quiet; then
  exit 0
fi

"${GIT[@]}" -c user.name="Sefer Backup" -c user.email="backup@sefer.local" \
  commit -q -m "backup: $(date -u +%Y-%m-%dT%H:%MZ)"

if "${GIT[@]}" remote get-url origin >/dev/null 2>&1; then
  "${GIT[@]}" push -q origin HEAD
fi
