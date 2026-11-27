# Deploy na VPS (Hostinger)

1. **Contratar** a Hostinger KVM 1 com o template **Ubuntu 24.04 LTS** (sem painel). Anote o IP.
   Cadastre sua chave SSH pública no painel (ou use a senha de root só nesta primeira vez).
2. **Domínio:** crie um registro DNS `A` de `notas.seudominio.com` apontando para o IP.
3. **Chave da CI** (no Mac): `ssh-keygen -t ed25519 -f ~/.ssh/sefer_ci -N "" -C sefer-ci`
4. **Provisionar:**
   ```bash
   scp deploy/provision.sh root@IP:/root/
   ssh root@IP "bash /root/provision.sh '$(cat ~/.ssh/id_ed25519.pub)' '$(cat ~/.ssh/sefer_ci.pub)'"
   ```
   Em OUTRO terminal, confirme que `ssh sefer@IP` funciona antes de fechar a sessão de root.
5. **Repositório de backup:**
   ```bash
   gh repo create sefer-vault --private
   gh repo deploy-key add <(echo "<chave impressa no passo 4>") --repo <usuario>/sefer-vault --allow-write --title vps
   ssh sefer@IP "sudo git -c safe.directory=/srv/sefer/vault -C /srv/sefer/vault remote add origin git@github.com:<usuario>/sefer-vault.git"
   ```
6. **.env do servidor:** `ssh sefer@IP`, depois `sudo -u deploy nano /srv/sefer/app/.env` com o conteúdo de `.env.example` (seção Produção) preenchido.
7. **Segredos da CI:**
   ```bash
   gh secret set DEPLOY_SSH_KEY < ~/.ssh/sefer_ci
   gh secret set DEPLOY_KNOWN_HOSTS --body "$(ssh-keyscan -t ed25519 IP)"
   gh variable set DEPLOY_HOST --body IP
   gh variable set DEPLOY_ENABLED --body true
   ```
8. **Primeiro deploy:** `gh workflow run CI --ref main && gh run watch --exit-status`
9. **Usuário de produção:** `ssh -t sefer@IP "cd /srv/sefer/app && docker compose exec app node apps/server/src/cli.ts setup"`
10. **Verificar:** abra `https://notas.seudominio.com`, faça login e, depois de 15 min, confira o primeiro commit em `sefer-vault` (log em `/var/log/sefer-backup.log`).
