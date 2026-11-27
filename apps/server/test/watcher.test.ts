import { mkdtempSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { openDb } from '../src/db.ts';
import { createIndexer } from '../src/index/indexer.ts';
import { startVaultWatcher } from '../src/index/watcher.ts';

async function waitFor(predicate: () => boolean, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error('timeout aguardando watcher');
}

test('watcher detecta criação, edição e remoção externa de arquivos .md', async () => {
  const vault = mkdtempSync(path.join(tmpdir(), 'sefer-watch-'));
  const db = openDb(':memory:');
  const indexer = createIndexer(db, vault);
  const watcher = await startVaultWatcher(vault, indexer);

  try {
    const file = path.join(vault, 'Externa.md');
    writeFileSync(file, '# Externa\n\nConteúdo inicial');
    await waitFor(() => indexer.listNotes().some((n) => n.path === 'Externa.md'));

    writeFileSync(file, '# Externa Atualizada\n\nPalavraUnicaWatcher');
    await waitFor(() => indexer.search('PalavraUnicaWatcher').length === 1);

    unlinkSync(file);
    await waitFor(() => indexer.listNotes().every((n) => n.path !== 'Externa.md'));
  } finally {
    await watcher.close();
  }
});
