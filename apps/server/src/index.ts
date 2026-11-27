import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDb } from './db.ts';

const config = loadConfig();
mkdirSync(config.VAULT_DIR, { recursive: true });
const db = openDb(path.join(config.DATA_DIR, 'sefer.db'));

serve(
  { fetch: createApp({ db, config }).fetch, hostname: config.HOST, port: config.PORT },
  (info) => {
    console.log(`Sefer em http://${config.HOST}:${info.port} (vault: ${config.VAULT_DIR})`);
  },
);
