import { cpSync, existsSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const target = path.join(root, 'dev-vault');

if (existsSync(target)) {
  console.log(`dev-vault já existe em ${target}; nada a fazer.`);
} else {
  cpSync(path.join(root, 'fixtures/vault'), target, { recursive: true });
  console.log(`dev-vault criado em ${target}.`);
}
