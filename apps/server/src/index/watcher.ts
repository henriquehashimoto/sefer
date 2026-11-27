import path from 'node:path';
import chokidar from 'chokidar';
import { IGNORED_VAULT_DIRS } from '../vault/paths.ts';
import type { Indexer } from './indexer.ts';

function toVaultRelPath(vaultDir: string, absPath: string): string | null {
  const rel = path.relative(vaultDir, absPath).replace(/\\/g, '/');
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  if (!rel.toLowerCase().endsWith('.md')) return null;
  const parts = rel.split('/');
  if (parts.some((p) => p.startsWith('.') || IGNORED_VAULT_DIRS.has(p))) return null;
  return rel;
}

export type VaultWatcher = {
  close(): Promise<void>;
};

export async function startVaultWatcher(vaultDir: string, indexer: Indexer): Promise<VaultWatcher> {
  const watcher = chokidar.watch(vaultDir, {
    ignoreInitial: true,
    ignored: (filePath) => {
      const rel = path.relative(vaultDir, filePath).replace(/\\/g, '/');
      if (!rel) return false;
      const parts = rel.split('/');
      return parts.some((p) => p.startsWith('.') || IGNORED_VAULT_DIRS.has(p));
    },
    awaitWriteFinish: { stabilityThreshold: 80, pollInterval: 25 },
  });

  const onUpsert = (absPath: string) => {
    const rel = toVaultRelPath(vaultDir, absPath);
    if (!rel) return;
    try {
      indexer.indexFile(rel);
    } catch {
      // Arquivo pode estar sendo movido/apagado simultaneamente.
    }
  };

  const onRemove = (absPath: string) => {
    const rel = toVaultRelPath(vaultDir, absPath);
    if (!rel) return;
    indexer.removeFile(rel);
  };

  watcher.on('add', onUpsert);
  watcher.on('change', onUpsert);
  watcher.on('unlink', onRemove);

  await new Promise<void>((resolve, reject) => {
    watcher.once('ready', () => resolve());
    watcher.once('error', reject);
  });

  return {
    close: () => watcher.close(),
  };
}
