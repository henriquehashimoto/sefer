import type { Db } from '../db.ts';

export type User = { passwordHash: string; totpSecret: string };

export function getUser(db: Db): User | undefined {
  const row = db.prepare('select password_hash, totp_secret from user where id = 1').get() as
    | { password_hash: string; totp_secret: string }
    | undefined;
  return row && { passwordHash: row.password_hash, totpSecret: row.totp_secret };
}

export function saveUser(db: Db, user: User): void {
  db.prepare(
    `insert into user (id, password_hash, totp_secret) values (1, ?, ?)
     on conflict(id) do update set password_hash = excluded.password_hash, totp_secret = excluded.totp_secret`,
  ).run(user.passwordHash, user.totpSecret);
  db.prepare('delete from session').run();
}
