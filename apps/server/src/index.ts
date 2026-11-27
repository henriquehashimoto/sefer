import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDb } from './db.ts';
import { createIndexer } from './index/indexer.ts';
import { startVaultWatcher } from './index/watcher.ts';

const config = loadConfig();
mkdirSync(config.VAULT_DIR, { recursive: true });
const db = openDb(path.join(config.DATA_DIR, 'sefer.db'));
const indexer = createIndexer(db, config.VAULT_DIR);
if (process.argv.includes('--reindex')) {
  indexer.rebuildAll();
} else {
  indexer.reindexAll();
}
const watcher = await startVaultWatcher(config.VAULT_DIR, indexer);

const server = serve(
  { fetch: createApp({ db, config, indexer }).fetch, hostname: config.HOST, port: config.PORT },
  (info) => {
    console.log(`Sefer em http://${config.HOST}:${info.port} (vault: ${config.VAULT_DIR})`);
  },
);

const shutdown = () => {
  void watcher.close();
  server.close();
  db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
