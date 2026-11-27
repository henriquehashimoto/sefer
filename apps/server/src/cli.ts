import path from 'node:path';
import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';
import QRCode from 'qrcode';
import { hashPassword } from './auth/password.ts';
import { generateSecret, otpauthUri, verifyTotp } from './auth/totp.ts';
import { saveUser } from './auth/users.ts';
import { loadConfig } from './config.ts';
import { openDb } from './db.ts';
import { createIndexer } from './index/indexer.ts';

async function ask(question: string, hidden = false): Promise<string> {
  if (!hidden || !stdin.isTTY) {
    const rl = createInterface({ input: stdin, output: stdout });
    const answer = await rl.question(question);
    rl.close();
    return answer.trim();
  }
  stdout.write(question);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding('utf8');
  return new Promise((resolve) => {
    let value = '';
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\u0003') process.exit(130);
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off('data', onData);
          stdout.write('\n');
          resolve(value);
          return;
        }
        value = ch === '\u007f' ? value.slice(0, -1) : value + ch;
      }
    };
    stdin.on('data', onData);
  });
}

async function setup() {
  const config = loadConfig();
  const db = openDb(path.join(config.DATA_DIR, 'sefer.db'));
  const password = await ask('Nova senha (mín. 12 caracteres): ', true);
  if (password.length < 12) throw new Error('Senha curta demais.');
  if ((await ask('Repita a senha: ', true)) !== password)
    throw new Error('As senhas não conferem.');

  const secret = generateSecret();
  stdout.write('\nEscaneie no app autenticador (Google Authenticator, 1Password, Aegis...):\n\n');
  stdout.write(await QRCode.toString(otpauthUri(secret), { type: 'terminal', small: true }));
  stdout.write(`\nOu digite a chave manualmente: ${secret}\n\n`);

  for (let attempt = 0; attempt < 3; attempt++) {
    const code = await ask('Código de 6 dígitos do app: ');
    if (verifyTotp(secret, code, Date.now())) {
      saveUser(db, { passwordHash: await hashPassword(password), totpSecret: secret });
      stdout.write('Usuário configurado. Sessões anteriores foram encerradas.\n');
      return;
    }
    stdout.write('Código inválido.\n');
  }
  throw new Error('Não foi possível validar o TOTP. Nada foi salvo.');
}

function reindex() {
  const config = loadConfig();
  const db = openDb(path.join(config.DATA_DIR, 'sefer.db'));
  const indexer = createIndexer(db, config.VAULT_DIR);
  indexer.rebuildAll();
  const count = indexer.listNotes().length;
  db.close();
  console.log(`Índice reconstruído: ${count} nota(s).`);
}

const [command] = process.argv.slice(2);
if (command === 'setup') {
  setup().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
} else if (command === 'reindex') {
  reindex();
} else {
  console.log('Uso: pnpm sefer <setup|reindex>');
  process.exit(command ? 1 : 0);
}
