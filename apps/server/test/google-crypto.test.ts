import { randomBytes } from 'node:crypto';
import { expect, test } from 'vitest';
import { decryptSecret, encryptSecret, parseTokenKey } from '../src/google/crypto.ts';

const key = randomBytes(32);

test('cifra e decifra tokens sem deixar o texto puro no resultado', () => {
  const secret = JSON.stringify({ refresh_token: '1//refresh-abc' });
  const sealed = encryptSecret(key, secret);
  expect(sealed).not.toContain('refresh-abc');
  expect(encryptSecret(key, secret)).not.toBe(sealed);
  expect(decryptSecret(key, sealed)).toBe(secret);
});

test('falha com chave errada ou conteúdo adulterado', () => {
  const sealed = encryptSecret(key, 'segredo');
  expect(() => decryptSecret(randomBytes(32), sealed)).toThrow();
  const [v, iv, tag, data] = sealed.split('.') as [string, string, string, string];
  const flipped = Buffer.from(data, 'base64url');
  flipped[0] = (flipped[0] ?? 0) ^ 1;
  expect(() => decryptSecret(key, [v, iv, tag, flipped.toString('base64url')].join('.'))).toThrow();
});

test('exige chave de 32 bytes em base64', () => {
  expect(parseTokenKey(key.toString('base64'))).toEqual(key);
  expect(() => parseTokenKey('curta')).toThrow();
});
