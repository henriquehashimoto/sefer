import { expect, test } from 'vitest';
import { createRateLimiter } from '../src/auth/rate-limit.ts';
import {
  createSession,
  deleteSession,
  SESSION_TTL_MS,
  validateSession,
} from '../src/auth/sessions.ts';
import { getUser, saveUser } from '../src/auth/users.ts';
import { openDb } from '../src/db.ts';

test('saveUser cria, substitui e encerra sessões', () => {
  const db = openDb(':memory:');
  expect(getUser(db)).toBeUndefined();
  saveUser(db, { passwordHash: 'h1', totpSecret: 's1' });
  const token = createSession(db, 0);
  saveUser(db, { passwordHash: 'h2', totpSecret: 's2' });
  expect(getUser(db)).toEqual({ passwordHash: 'h2', totpSecret: 's2' });
  expect(validateSession(db, token, 1)).toBe(false);
});

test('sessão vale até expirar e some no logout', () => {
  const db = openDb(':memory:');
  const token = createSession(db, 1000);
  expect(validateSession(db, token, 1000 + SESSION_TTL_MS - 1)).toBe(true);
  expect(validateSession(db, token, 1000 + SESSION_TTL_MS)).toBe(false);
  const other = createSession(db, 0);
  deleteSession(db, other);
  expect(validateSession(db, other, 1)).toBe(false);
  expect(validateSession(db, 'inexistente', 1)).toBe(false);
});

test('rate limiter bloqueia após o máximo e libera depois da janela', () => {
  const limiter = createRateLimiter({ max: 2, windowMs: 1000 });
  expect(limiter.hit('ip', 0)).toBe(true);
  expect(limiter.hit('ip', 1)).toBe(true);
  expect(limiter.hit('ip', 2)).toBe(false);
  expect(limiter.hit('outro', 2)).toBe(true);
  expect(limiter.hit('ip', 1000)).toBe(true);
  limiter.reset('ip');
  expect(limiter.hit('ip', 1001)).toBe(true);
});
