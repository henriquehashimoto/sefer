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
  `create table notes (
     path text primary key,
     title text not null,
     hash text not null,
     mtime_ms integer not null,
     frontmatter_json text not null
   );
   create table note_aliases (
     path text not null references notes(path) on delete cascade,
     alias text not null
   );
   create index idx_note_aliases_alias on note_aliases(lower(alias));
   create table note_tags (
     path text not null references notes(path) on delete cascade,
     tag text not null
   );
   create index idx_note_tags_tag on note_tags(lower(tag));
   create table note_links (
     source_path text not null references notes(path) on delete cascade,
     target_raw text not null,
     target_path text,
     heading text,
     alias text,
     is_embed integer not null default 0,
     line_number integer not null,
     line_text text not null
   );
   create index idx_note_links_target on note_links(target_path);
   create index idx_note_links_source on note_links(source_path);
   create virtual table notes_fts using fts5(
     path unindexed,
     title,
     aliases,
     tags,
     body,
     tokenize='unicode61 remove_diacritics 2'
   );`,
  `create table google_account (
     account_id text primary key,
     email text not null,
     tokens text not null,
     updated_at integer not null
   );`,
  `alter table notes add column event_id text;
   create index idx_notes_event_id on notes(event_id);
   update notes
      set event_id = trim(json_extract(frontmatter_json, '$.event'))
    where json_type(frontmatter_json, '$.event') = 'text'
      and trim(json_extract(frontmatter_json, '$.event')) != '';`,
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
