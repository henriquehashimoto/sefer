import { randomBytes } from 'node:crypto';
import { expect } from 'vitest';
import { createFakeGoogle } from './fake-google.ts';
import { sessionCookie, setupApp } from './helpers.ts';

export const GOOGLE_ENV = {
  GOOGLE_CLIENT_ID: 'client-id',
  GOOGLE_CLIENT_SECRET: 'client-secret',
  GOOGLE_TOKEN_KEY: randomBytes(32).toString('base64'),
  GOOGLE_BASE_URL: 'http://google.test',
};

export async function googleClient({ configured = true } = {}) {
  const google = createFakeGoogle({ now: () => Date.UTC(2026, 10, 27, 12, 0, 0) });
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
