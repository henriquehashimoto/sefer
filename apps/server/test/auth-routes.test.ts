import { expect, test } from 'vitest';
import { SESSION_TTL_MS } from '../src/auth/sessions.ts';
import { PASSWORD, sessionCookie, setupApp } from './helpers.ts';

test('health é público', async () => {
  const { app } = await setupApp();
  expect((await app.request('/api/health')).status).toBe(200);
});

test('rotas protegidas exigem sessão', async () => {
  const { app } = await setupApp();
  expect((await app.request('/api/me')).status).toBe(401);
});

test('login válido cria sessão httpOnly; logout encerra', async () => {
  const { app, login } = await setupApp();
  const res = await login();
  expect(res.status).toBe(200);
  expect(res.headers.get('set-cookie')).toMatch(/HttpOnly/i);
  const cookie = sessionCookie(res);
  expect((await app.request('/api/me', { headers: { cookie } })).status).toBe(200);
  const logoutRes = await app.request('/api/auth/logout', {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
  });
  expect(logoutRes.status).toBe(200);
  expect((await app.request('/api/me', { headers: { cookie } })).status).toBe(401);
});

test('senha errada ou código errado retornam 401', async () => {
  const { login, validCode } = await setupApp();
  expect((await login('errada')).status).toBe(401);
  expect((await login(PASSWORD, validCode(-10 * 60_000))).status).toBe(401);
});

test('corpo inválido retorna 400', async () => {
  const { login } = await setupApp();
  expect((await login(PASSWORD, '12')).status).toBe(400);
});

test('sem usuário configurado retorna 503', async () => {
  const { login } = await setupApp({ withUser: false });
  const res = await login();
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({ error: 'not_configured' });
});

test('bloqueia após 5 tentativas, mesmo com credenciais certas', async () => {
  const { login } = await setupApp();
  for (let i = 0; i < 5; i++) expect((await login('errada')).status).toBe(401);
  expect((await login()).status).toBe(429);
});

test('sessão expira após o TTL', async () => {
  const { app, clock, login } = await setupApp();
  const cookie = sessionCookie(await login());
  clock.advance(SESSION_TTL_MS);
  expect((await app.request('/api/me', { headers: { cookie } })).status).toBe(401);
});

test('CSRF: formulário de outra origem é recusado', async () => {
  const { app } = await setupApp();
  const res = await app.request('/api/auth/logout', {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      origin: 'https://evil.example',
    },
  });
  expect(res.status).toBe(403);
});
