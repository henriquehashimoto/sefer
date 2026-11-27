import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { openDb } from '../src/db.ts';

const version = (db: ReturnType<typeof openDb>) =>
  (db.prepare('pragma user_version').get() as { user_version: number }).user_version;

test('aplica migrações em banco novo', () => {
  const db = openDb(':memory:');
  expect(version(db)).toBe(2);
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
  expect(version(db)).toBe(2);
});
