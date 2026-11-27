import { mkdtempSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { openDb } from '../src/db.ts';
import { createIndexer } from '../src/index/indexer.ts';
import { writeNote } from '../src/vault/service.ts';

function setup() {
  const vault = mkdtempSync(path.join(tmpdir(), 'sefer-idx-'));
  const db = openDb(':memory:');
  const indexer = createIndexer(db, vault);
  return { vault, db, indexer };
}

test('reindexAll indexa notas, aliases, tags e resolve links estilo Obsidian', () => {
  const { vault, indexer } = setup();
  writeNote(
    vault,
    'Bem-vindo.md',
    `---
aliases: [Início]
tags: [sefer]
---
# Bem-vindo

Veja [[Sefer]] e a nota de [[2026-11-27|hoje]]. #dica`,
  );
  writeNote(
    vault,
    'Projetos/Sefer.md',
    '# Sefer\n\nVolta para [[Início]] e [[Inexistente]]. #sefer',
  );
  writeNote(vault, 'Daily/2026-11-27.md', '# 2026-11-27\n\nComecei [[Projetos/Sefer]].');

  indexer.reindexAll();

  expect(indexer.listNotes().map((n) => n.path)).toEqual([
    'Bem-vindo.md',
    'Daily/2026-11-27.md',
    'Projetos/Sefer.md',
  ]);
  expect(indexer.listTags()).toEqual([
    { tag: 'sefer', count: 2 },
    { tag: 'dica', count: 1 },
  ]);

  // Backlinks para Projetos/Sefer.md (vem de Bem-vindo via [[Sefer]] e Daily via [[Projetos/Sefer]])
  const seferBacklinks = indexer.getBacklinks('Projetos/Sefer.md');
  expect(seferBacklinks.map((b) => b.sourcePath)).toEqual(['Bem-vindo.md', 'Daily/2026-11-27.md']);

  // Backlinks para Bem-vindo.md via alias [[Início]]
  const welcomeBacklinks = indexer.getBacklinks('Bem-vindo.md');
  expect(welcomeBacklinks.map((b) => b.sourcePath)).toEqual(['Projetos/Sefer.md']);
});

test('search usa FTS5 ignorando acentos e retorna snippets', () => {
  const { vault, indexer } = setup();
  writeNote(vault, 'Receitas/Pao.md', '# Pão de Queijo\n\nReceita mineira quentinha.');
  writeNote(vault, 'Projetos/Sefer.md', '# Sefer\n\nAplicativo de notas em Markdown.');
  indexer.reindexAll();

  const res = indexer.search('pao mineira');
  expect(res).toHaveLength(1);
  expect(res[0]?.path).toBe('Receitas/Pao.md');
  expect(res[0]?.snippet.toLowerCase()).toContain('mineira');

  // Busca por prefixo também funciona
  const prefix = indexer.search('markd');
  expect(prefix.map((r) => r.path)).toEqual(['Projetos/Sefer.md']);

  // Fallback por caminho/pasta e substring no meio da palavra
  expect(indexer.search('Receitas/').map((r) => r.path)).toEqual(['Receitas/Pao.md']);
  expect(indexer.search('ueijo').map((r) => r.path)).toEqual(['Receitas/Pao.md']);

  // rebuildAll limpa e reconstrói o índice mantendo os mesmos resultados
  indexer.rebuildAll();
  expect(indexer.listNotes()).toHaveLength(2);
});

test('indexFile e removeFile atualizam incrementalmente e re-resolvem links', () => {
  const { vault, indexer } = setup();
  writeNote(vault, 'A.md', 'Link para [[B]].');
  indexer.reindexAll();
  expect(indexer.getBacklinks('B.md')).toEqual([]);

  // Cria B.md depois -> link em A.md deve passar a resolver para B.md
  writeNote(vault, 'B.md', '# Nota B');
  indexer.indexFile('B.md');
  expect(indexer.getBacklinks('B.md').map((b) => b.sourcePath)).toEqual(['A.md']);

  // Remove B.md -> sai do índice e backlinks ficam vazios
  unlinkSync(path.join(vault, 'B.md'));
  indexer.removeFile('B.md');
  expect(indexer.listNotes().map((n) => n.path)).toEqual(['A.md']);
  expect(indexer.getBacklinks('B.md')).toEqual([]);
});
