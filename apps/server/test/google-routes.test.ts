import { randomBytes } from 'node:crypto';
import { expect, test } from 'vitest';
import { createFakeGoogle, FAKE_EMAIL } from './fake-google.ts';
import { sessionCookie, setupApp } from './helpers.ts';

export const GOOGLE_ENV = {
  GOOGLE_CLIENT_ID: 'client-id',
  GOOGLE_CLIENT_SECRET: 'client-secret',
  GOOGLE_TOKEN_KEY: randomBytes(32).toString('base64'),
  GOOGLE_BASE_URL: 'http://google.test',
};

export async function googleClient({ configured = true } = {}) {
  const google = createFakeGoogle();
  const ctx = await setupApp({ env: configured ? GOOGLE_ENV : {}, fetch: google.fetch });
  const cookie = sessionCookie(await ctx.login());
  const req = (url: string, init: RequestInit = {}) =>
    ctx.app.request(url, {
      ...init,
      headers: {
        cookie,
        origin: 'http://localhost:5173',
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        ...init.headers,
      },
    });
  const json = async (url: string, init?: RequestInit) => {
    const res = await req(url, init);
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  // Simula o navegador: Sefer → Google (consentimento) → callback do Sefer.
  const connect = async () => {
    const start = await req('/api/google/connect');
    expect(start.status).toBe(302);
    const consent = await google.fetch(start.headers.get('location') ?? '');
    const callback = new URL(consent.headers.get('location') ?? '');
    return req(callback.pathname + callback.search);
  };
  return { ...ctx, google, req, json, connect };
}

test('status mostra que o Google não está configurado quando faltam as variáveis', async () => {
  const { json, req } = await googleClient({ configured: false });
  expect((await json('/api/google/status')).body).toEqual({
    configured: false,
    connected: false,
    email: null,
  });
  expect((await req('/api/google/connect')).status).toBe(503);
});

test('conecta a conta pelo OAuth e mostra o e-mail conectado', async () => {
  const { json, connect, google } = await googleClient();
  expect((await json('/api/google/status')).body).toMatchObject({
    configured: true,
    connected: false,
  });

  const done = await connect();
  expect(done.status).toBe(302);
  expect(done.headers.get('location')).toBe('/?view=calendar');

  const params = google.state.lastAuthParams;
  expect(params?.get('client_id')).toBe('client-id');
  expect(params?.get('redirect_uri')).toBe('http://localhost:5173/api/google/callback');
  expect(params?.get('access_type')).toBe('offline');
  expect(params?.get('scope')?.split(' ').sort()).toEqual([
    'https://www.googleapis.com/auth/calendar.events',
    'https://www.googleapis.com/auth/calendar.readonly',
  ]);

  expect((await json('/api/google/status')).body).toEqual({
    configured: true,
    connected: true,
    email: FAKE_EMAIL,
  });
});

test('rejeita callback com state inválido e exige a sessão do Sefer', async () => {
  const { req, app, json } = await googleClient();
  const forged = await req('/api/google/callback?code=fake-code&state=forjado');
  expect(forged.status).toBe(302);
  expect(forged.headers.get('location')).toBe('/?view=calendar&google_error=invalid_state');
  expect((await json('/api/google/status')).body).toMatchObject({ connected: false });

  expect((await app.request('/api/google/connect')).status).toBe(401);
  expect((await app.request('/api/google/callback?code=fake-code&state=x')).status).toBe(401);
});

test('desconectar revoga o token no Google e volta ao estado inicial', async () => {
  const { json, connect, google } = await googleClient();
  await connect();
  const refresh = [...google.state.refreshTokens][0];

  const res = await json('/api/google/disconnect', { method: 'POST' });
  expect(res.status).toBe(200);
  expect(google.state.revoked).toEqual([refresh]);
  expect((await json('/api/google/status')).body).toMatchObject({ connected: false, email: null });
});

test('renova o access token expirado sem intervenção do usuário', async () => {
  const { json, connect, google, clock } = await googleClient();
  await connect();
  expect(google.state.tokenRequests).toBe(1);

  clock.advance(2 * 60 * 60_000);
  const res = await json('/api/calendar/calendars');
  expect(res.status).toBe(200);
  expect(google.state.tokenRequests).toBe(2);

  // Access token revogado do lado do Google antes de expirar: renova e repete a chamada.
  google.state.accessTokens.clear();
  expect((await json('/api/calendar/calendars')).status).toBe(200);
  expect(google.state.tokenRequests).toBe(3);
});
