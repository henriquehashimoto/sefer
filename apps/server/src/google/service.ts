import { randomBytes } from 'node:crypto';
import type { Config } from '../config.ts';
import type { Db } from '../db.ts';
import { decryptSecret, encryptSecret, parseTokenKey } from './crypto.ts';

export const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.readonly',
];

export class GoogleNotConfiguredError extends Error {}
export class GoogleNotConnectedError extends Error {}
/** Refresh token revogado ou expirado: o usuário precisa reconectar. */
export class GoogleReauthError extends Error {}
/** Google fora do ar ou inacessível. */
export class GoogleUnavailableError extends Error {}
/** Google recusou a requisição (4xx que não é de autenticação). */
export class GoogleRequestError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Tokens = { accessToken: string; refreshToken: string; expiresAt: number };
type AccountRow = { account_id: string; email: string; tokens: string };

const STATE_TTL_MS = 10 * 60_000;
const EXPIRY_MARGIN_MS = 60_000;

function endpoints(base?: string) {
  return base
    ? {
        auth: `${base}/o/oauth2/v2/auth`,
        token: `${base}/token`,
        revoke: `${base}/revoke`,
        api: `${base}/calendar/v3`,
      }
    : {
        auth: 'https://accounts.google.com/o/oauth2/v2/auth',
        token: 'https://oauth2.googleapis.com/token',
        revoke: 'https://oauth2.googleapis.com/revoke',
        api: 'https://www.googleapis.com/calendar/v3',
      };
}

export type GoogleClient = ReturnType<typeof createGoogleClient>;

export function createGoogleClient({
  db,
  config,
  fetch = globalThis.fetch,
  now = Date.now,
}: {
  db: Db;
  config: Config;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
}) {
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = config;
  const key = config.GOOGLE_TOKEN_KEY ? parseTokenKey(config.GOOGLE_TOKEN_KEY) : null;
  const configured = Boolean(clientId && clientSecret && key);
  const urls = endpoints(config.GOOGLE_BASE_URL);
  const redirectUri = `${config.PUBLIC_ORIGIN}/api/google/callback`;
  const pendingStates = new Map<string, number>();

  const requireConfig = () => {
    if (!configured || !clientId || !clientSecret || !key) throw new GoogleNotConfiguredError();
    return { clientId, clientSecret, key };
  };

  const loadAccount = () =>
    db.prepare('select account_id, email, tokens from google_account limit 1').get() as
      | AccountRow
      | undefined;

  const saveTokens = (accountId: string, email: string, tokens: Tokens) => {
    const sealed = encryptSecret(requireConfig().key, JSON.stringify(tokens));
    db.prepare(
      `insert into google_account (account_id, email, tokens, updated_at) values (?, ?, ?, ?)
       on conflict(account_id) do update set email = excluded.email, tokens = excluded.tokens,
       updated_at = excluded.updated_at`,
    ).run(accountId, email, sealed, now());
  };

  const send = async (url: string, init?: RequestInit) => {
    try {
      return await fetch(url, init);
    } catch {
      throw new GoogleUnavailableError('Google inacessível');
    }
  };

  const tokenRequest = async (params: Record<string, string>) => {
    const { clientId, clientSecret } = requireConfig();
    const res = await send(urls.token, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...params }),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.status >= 500) throw new GoogleUnavailableError('Google fora do ar');
    if (!res.ok) {
      if (body.error === 'invalid_grant') throw new GoogleReauthError('reconexão necessária');
      throw new GoogleRequestError(res.status, String(body.error ?? 'token_error'));
    }
    return body as { access_token: string; refresh_token?: string; expires_in: number };
  };

  const currentTokens = (): { account: AccountRow; tokens: Tokens } => {
    const account = loadAccount();
    if (!account) throw new GoogleNotConnectedError();
    const tokens = JSON.parse(decryptSecret(requireConfig().key, account.tokens)) as Tokens;
    return { account, tokens };
  };

  const refresh = async (account: AccountRow, tokens: Tokens) => {
    const res = await tokenRequest({
      grant_type: 'refresh_token',
      refresh_token: tokens.refreshToken,
    });
    const next: Tokens = {
      accessToken: res.access_token,
      refreshToken: res.refresh_token ?? tokens.refreshToken,
      expiresAt: now() + res.expires_in * 1000,
    };
    saveTokens(account.account_id, account.email, next);
    return next.accessToken;
  };

  const accessToken = async (force = false) => {
    const { account, tokens } = currentTokens();
    if (!force && tokens.expiresAt - EXPIRY_MARGIN_MS > now()) return tokens.accessToken;
    return refresh(account, tokens);
  };

  const call = async (token: string, path: string, init: RequestInit = {}) =>
    send(`${urls.api}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${token}`,
        ...(init.body ? { 'content-type': 'application/json' } : {}),
      },
    });

  /** Chama a Calendar API, renovando o access token uma vez se o Google recusar. */
  const api = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    let res = await call(await accessToken(), path, init);
    if (res.status === 401) res = await call(await accessToken(true), path, init);
    if (res.status === 401) throw new GoogleReauthError('reconexão necessária');
    if (res.status >= 500) throw new GoogleUnavailableError('Google fora do ar');
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new GoogleRequestError(res.status, body.error?.message ?? 'google_error');
    }
    return (res.status === 204 ? null : await res.json()) as T;
  };

  return {
    configured,

    status() {
      const account = configured ? loadAccount() : undefined;
      return { configured, connected: Boolean(account), email: account?.email ?? null };
    },

    authUrl() {
      const { clientId } = requireConfig();
      const state = randomBytes(16).toString('hex');
      for (const [s, exp] of pendingStates) if (exp < now()) pendingStates.delete(s);
      pendingStates.set(state, now() + STATE_TTL_MS);
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: GOOGLE_SCOPES.join(' '),
        access_type: 'offline',
        prompt: 'consent',
        include_granted_scopes: 'true',
        state,
      });
      return `${urls.auth}?${params}`;
    },

    /** Consome o state (uso único) e troca o código pelos tokens. */
    async connect(code: string, state: string) {
      const expires = pendingStates.get(state);
      pendingStates.delete(state);
      if (!expires || expires < now()) return false;
      const res = await tokenRequest({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      });
      if (!res.refresh_token) throw new GoogleRequestError(400, 'sem refresh token');
      const primaryRes = await call(res.access_token, '/calendars/primary');
      if (primaryRes.status >= 500) throw new GoogleUnavailableError('Google fora do ar');
      if (!primaryRes.ok) throw new GoogleRequestError(primaryRes.status, 'primary_calendar');
      // O id da agenda principal é o e-mail da conta.
      const { id: email } = (await primaryRes.json()) as { id: string };
      db.prepare('delete from google_account').run(); // v1: uma conta só
      saveTokens(email, email, {
        accessToken: res.access_token,
        refreshToken: res.refresh_token,
        expiresAt: now() + res.expires_in * 1000,
      });
      return true;
    },

    async disconnect() {
      if (!configured || !loadAccount()) return;
      let refreshToken: string | null = null;
      try {
        refreshToken = currentTokens().tokens.refreshToken;
      } catch {
        // Chave trocada ou dado corrompido: ainda assim apaga a conexão local.
      }
      db.prepare('delete from google_account').run();
      if (!refreshToken) return;
      // Melhor esforço: o token local já foi apagado mesmo se o Google não responder.
      await send(`${urls.revoke}?token=${encodeURIComponent(refreshToken)}`, {
        method: 'POST',
      }).catch(() => undefined);
    },

    api,
  };
}
