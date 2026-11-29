import path from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { csrf } from 'hono/csrf';
import { z } from 'zod';
import { verifyPassword } from './auth/password.ts';
import { createRateLimiter } from './auth/rate-limit.ts';
import {
  createSession,
  deleteSession,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  validateSession,
} from './auth/sessions.ts';
import { verifyTotp } from './auth/totp.ts';
import { getUser } from './auth/users.ts';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import { createGoogleClient } from './google/service.ts';
import { createIndexer, type Indexer } from './index/indexer.ts';
import { registerCalendarRoutes } from './routes/calendar.ts';
import { registerNoteRoutes } from './routes/notes.ts';
import { registerSettingsRoutes } from './routes/settings.ts';

const LoginBody = z.object({
  password: z.string().min(1).max(1024),
  code: z.string().regex(/^\d{6}$/),
});

export type AppDeps = {
  db: Db;
  config: Config;
  indexer?: Indexer;
  now?: () => number;
  /** fetch usado para falar com o Google (injetável nos testes). */
  fetch?: typeof globalThis.fetch;
};

export function createApp({ db, config, indexer, now = Date.now, fetch }: AppDeps) {
  const app = new Hono();
  const noteIndexer = indexer ?? createIndexer(db, config.VAULT_DIR);
  const loginLimiter = createRateLimiter({ max: 5, windowMs: 15 * 60_000 });
  const secureCookie = config.NODE_ENV === 'production';

  app.use('/api/*', csrf({ origin: config.PUBLIC_ORIGIN }));

  // Rotas públicas: registradas antes do guard de sessão.
  app.get('/api/health', (c) => c.json({ ok: true }));

  app.post('/api/auth/login', async (c) => {
    const clientKey = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
    if (!loginLimiter.hit(clientKey, now())) return c.json({ error: 'too_many_attempts' }, 429);
    const parsed = LoginBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
    const user = getUser(db);
    if (!user) return c.json({ error: 'not_configured' }, 503);
    const valid =
      (await verifyPassword(user.passwordHash, parsed.data.password)) &&
      verifyTotp(user.totpSecret, parsed.data.code, now());
    if (!valid) return c.json({ error: 'invalid_credentials' }, 401);
    loginLimiter.reset(clientKey);
    setCookie(c, SESSION_COOKIE, createSession(db, now()), {
      httpOnly: true,
      secure: secureCookie,
      sameSite: 'Lax',
      path: '/',
      maxAge: SESSION_TTL_MS / 1000,
    });
    return c.json({ ok: true });
  });

  app.post('/api/auth/logout', (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) deleteSession(db, token);
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.json({ ok: true });
  });

  app.use('/api/*', async (c, next) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (!token || !validateSession(db, token, now())) return c.json({ error: 'unauthorized' }, 401);
    await next();
  });

  app.get('/api/me', (c) => c.json({ ok: true }));
  registerNoteRoutes(app, config.VAULT_DIR, noteIndexer);
  registerSettingsRoutes(app, config.VAULT_DIR);
  registerCalendarRoutes(
    app,
    createGoogleClient({ db, config, fetch, now }),
    config.VAULT_DIR,
    noteIndexer,
  );
  app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404));

  if (config.WEB_DIST) {
    const root = path.relative(process.cwd(), config.WEB_DIST);
    app.use('/*', serveStatic({ root }));
    app.get('*', serveStatic({ path: path.join(root, 'index.html') }));
  }

  return app;
}
