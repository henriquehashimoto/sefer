# Google Agenda: configuração do Google Cloud

Passo a passo para criar o cliente OAuth que o Sefer usa para ler e editar o Google Agenda. Só é necessário uma vez por instalação. Os testes automáticos não dependem disso: eles usam um Google falso.

## 1. Projeto e API

1. Abra <https://console.cloud.google.com/> e crie um projeto (ex.: `sefer`).
2. Em **APIs e serviços → Biblioteca**, procure **Google Calendar API** e clique em **Ativar**.

## 2. Tela de consentimento OAuth

1. Em **APIs e serviços → Tela de consentimento OAuth** (ou **Google Auth Platform → Branding**), escolha o tipo **Externo**.
2. Preencha nome do app (`Sefer`), e-mail de suporte e e-mail do desenvolvedor.
3. Em **Escopos** (ou **Acesso a dados**), adicione:
   - `https://www.googleapis.com/auth/calendar.events`
   - `https://www.googleapis.com/auth/calendar.readonly`
4. Em **Público-alvo**, clique em **Publicar app** para mudar o status para **Em produção**.
   - Importante: em modo **Teste**, o refresh token expira em 7 dias e o Sefer pede reconexão toda semana.
   - Não é preciso enviar o app para verificação. No primeiro login, o Google mostra uma vez a tela "O Google não verificou este app": clique em **Avançado → Acessar Sefer (não seguro)**.

## 3. Cliente OAuth

1. Em **APIs e serviços → Credenciais → Criar credenciais → ID do cliente OAuth**, escolha **Aplicativo da Web**.
2. Em **URIs de redirecionamento autorizados**, adicione:
   - Desenvolvimento: `http://localhost:5173/api/google/callback`
   - Produção: `https://notas.seudominio.com/api/google/callback` (o mesmo domínio de `PUBLIC_ORIGIN`)
3. Copie o **ID do cliente** e a **chave secreta do cliente**.

## 4. Variáveis de ambiente

No `.env` da raiz (desenvolvimento) e em `/srv/sefer/app/.env` (VPS):

```sh
GOOGLE_CLIENT_ID=123-abc.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-...
# Chave que cifra os tokens no disco (AES-256-GCM). Gere uma vez e guarde: trocá-la exige reconectar.
GOOGLE_TOKEN_KEY=$(openssl rand -base64 32)
```

Gere a chave com `openssl rand -base64 32` e cole o resultado (o `.env` não executa comandos).

O redirect enviado ao Google é `PUBLIC_ORIGIN` + `/api/google/callback` e precisa bater exatamente com um dos URIs do passo 3 (senão o Google responde `redirect_uri_mismatch`). No `.env` de desenvolvimento, não defina `PUBLIC_ORIGIN` nem `NODE_ENV=production` (o bloco de produção do `.env.example` é só para a VPS).

## 5. Conectar

1. Reinicie o servidor (`pnpm dev` ou o container na VPS).
2. No Sefer, abra **Calendário → Conectar Google Agenda** e autorize.
3. O calendário mostra "Conectado como …". Para trocar de conta, use **Desconectar** e conecte de novo.
