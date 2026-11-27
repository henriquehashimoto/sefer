import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

const MIGRATIONS = [
  `create table user (
     id integer primary key check (id = 1),
     password_hash text not null,
     totp_secret text not null,
     created_at text not null default (datetime('now'))
   );
   create table session (
     token_hash text primary key,
     created_at integer not null,
     expires_at integer not null
   );`,
];

export function openDb(file: string): Db {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('pragma journal_mode = wal; pragma foreign_keys = on;');
  migrate(db);
  return db;
}

function migrate(db: Db) {
  const { user_version } = db.prepare('pragma user_version').get() as { user_version: number };
  MIGRATIONS.slice(user_version).forEach((sql, i) => {
    db.exec('begin');
    db.exec(sql);
    db.exec(`pragma user_version = ${user_version + i + 1}`);
    db.exec('commit');
  });
}
