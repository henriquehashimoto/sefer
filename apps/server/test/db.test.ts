import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';
import { openDb } from '../src/db.ts';

const version = (db: ReturnType<typeof openDb>) =>
  (db.prepare('pragma user_version').get() as { user_version: number }).user_version;

test('aplica migrações em banco novo', () => {
  const db = openDb(':memory:');
  expect(version(db)).toBe(4);
  const tables = db.prepare("select name from sqlite_master where type = 'table'").all();
  expect(tables.map((t) => t.name)).toEqual(
    expect.arrayContaining([
      'user',
      'session',
      'notes',
      'note_aliases',
      'note_tags',
      'note_links',
      'notes_fts',
    ]),
  );
});

test('reabrir não reaplica migrações e cria a pasta', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'sefer-db-')), 'nested', 'sefer.db');
  openDb(file).close();
  const db = openDb(file);
  expect(version(db)).toBe(4);
});

test('migração v4 faz backfill de event_id a partir do frontmatter existente', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'sefer-db-v3-')), 'sefer.db');
  // Cria um banco simulando o esquema v3 com notas já indexadas.
  const legacy = new DatabaseSync(file);
  legacy.exec(`
    create table notes (
      path text primary key,
      title text not null,
      hash text not null,
      mtime_ms integer not null,
      frontmatter_json text not null
    );
    pragma user_version = 3;
  `);
  const ins = legacy.prepare(
    'insert into notes (path, title, hash, mtime_ms, frontmatter_json) values (?, ?, ?, ?, ?)',
  );
  ins.run('Eventos/Reuniao.md', 'Reunião', 'h1', 1, JSON.stringify({ event: '  ev-123  ' }));
  ins.run('Eventos/Vazio.md', 'Vazio', 'h2', 1, JSON.stringify({ event: '   ' }));
  ins.run('Eventos/Lista.md', 'Lista', 'h3', 1, JSON.stringify({ event: ['a', 'b'] }));
  ins.run('SemEvento.md', 'Sem', 'h4', 1, JSON.stringify({ tags: ['x'] }));
  legacy.close();

  const migrated = openDb(file);
  expect(version(migrated)).toBe(4);
  const rows = migrated.prepare('select path, event_id from notes order by path asc').all();
  expect(rows).toEqual([
    { path: 'Eventos/Lista.md', event_id: null },
    { path: 'Eventos/Reuniao.md', event_id: 'ev-123' },
    { path: 'Eventos/Vazio.md', event_id: null },
    { path: 'SemEvento.md', event_id: null },
  ]);
  migrated.close();
});
