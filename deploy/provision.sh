#!/usr/bin/env bash
# Provisiona uma VPS Ubuntu 24.04 limpa para o Sefer. Rode como root, uma vez:
#   bash provision.sh "<sua chave pública SSH>" "<chave pública da CI>"
set -euo pipefail

ADMIN_USER="${ADMIN_USER:-sefer}"
ADMIN_KEY="${1:?informe sua chave pública SSH}"
DEPLOY_KEY="${2:?informe a chave pública da CI}"
BASE=/srv/sefer
VAULT_GIT=(git -c safe.directory="$BASE/vault" -C "$BASE/vault")

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get -y upgrade
apt-get install -y ca-certificates curl git rsync ufw unattended-upgrades
command -v docker >/dev/null || curl -fsSL https://get.docker.com | sh

add_user() {
  local name="$1" key="$2"
  id "$name" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$name"
  install -d -m 700 -o "$name" -g "$name" "/home/$name/.ssh"
  echo "$key" > "/home/$name/.ssh/authorized_keys"
  chown "$name:$name" "/home/$name/.ssh/authorized_keys"
  chmod 600 "/home/$name/.ssh/authorized_keys"
}

add_user "$ADMIN_USER" "$ADMIN_KEY"
usermod -aG sudo,docker "$ADMIN_USER"
echo "$ADMIN_USER ALL=(ALL) NOPASSWD:ALL" > "/etc/sudoers.d/90-$ADMIN_USER"
chmod 440 "/etc/sudoers.d/90-$ADMIN_USER"

add_user deploy "$DEPLOY_KEY"
usermod -aG docker deploy

# Pastas: o container roda como "node" (uid 1000).
install -d -o deploy -g deploy "$BASE/app"
install -d -o 1000 -g 1000 "$BASE/data" "$BASE/vault"

# Backup do vault: repositório git + chave exclusiva para o deploy key do GitHub.
[ -d "$BASE/vault/.git" ] || "${VAULT_GIT[@]}" init -q -b main
install -d -m 700 /root/.ssh
[ -f /root/.ssh/sefer_vault_backup ] ||
  ssh-keygen -q -t ed25519 -N "" -C "sefer-vault-backup" -f /root/.ssh/sefer_vault_backup
"${VAULT_GIT[@]}" config core.sshCommand \
  "ssh -i /root/.ssh/sefer_vault_backup -o StrictHostKeyChecking=accept-new"
echo "*/15 * * * * root bash $BASE/app/deploy/backup/vault-backup.sh $BASE/vault >> /var/log/sefer-backup.log 2>&1" \
  > /etc/cron.d/sefer-backup

# SSH: só chave, sem root.
cat > /etc/ssh/sshd_config.d/99-sefer.conf <<'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
EOF
sshd -t && systemctl reload ssh

# Firewall.
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

dpkg-reconfigure -f noninteractive unattended-upgrades

echo
echo "Pronto. ANTES de fechar esta sessão, teste em outro terminal: ssh $ADMIN_USER@<ip>"
echo "Chave pública do backup (adicione como deploy key COM escrita no repositório sefer-vault):"
cat /root/.ssh/sefer_vault_backup.pub
