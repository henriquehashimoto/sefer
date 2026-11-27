import { createHash, randomBytes } from 'node:crypto';
import type { Db } from '../db.ts';

export const SESSION_COOKIE = 'sefer_session';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function createSession(db: Db, now: number): string {
  const token = randomBytes(32).toString('base64url');
  db.prepare('insert into session (token_hash, created_at, expires_at) values (?, ?, ?)').run(
    hashToken(token),
    now,
    now + SESSION_TTL_MS,
  );
  return token;
}

export function validateSession(db: Db, token: string, now: number): boolean {
  const row = db
    .prepare('select expires_at from session where token_hash = ?')
    .get(hashToken(token)) as { expires_at: number } | undefined;
  if (!row) return false;
  if (row.expires_at <= now) {
    deleteSession(db, token);
    return false;
  }
  return true;
}

export function deleteSession(db: Db, token: string): void {
  db.prepare('delete from session where token_hash = ?').run(hashToken(token));
}
