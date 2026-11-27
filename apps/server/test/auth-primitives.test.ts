import { expect, test } from 'vitest';
import { hashPassword, verifyPassword } from '../src/auth/password.ts';
import {
  base32Decode,
  base32Encode,
  generateSecret,
  generateTotp,
  otpauthUri,
  verifyTotp,
} from '../src/auth/totp.ts';

const RFC_KEY = Buffer.from('12345678901234567890');

test.each([
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
])('RFC 6238 em T=%i', (seconds, expected) => {
  expect(generateTotp(RFC_KEY, seconds * 1000, 8)).toBe(expected);
});

test('base32 ida e volta', () => {
  const secret = generateSecret();
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  expect(base32Encode(base32Decode(secret))).toBe(secret);
  expect(base32Encode(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
});

test('verifyTotp aceita ±1 janela e rejeita fora dela', () => {
  const secret = generateSecret();
  const now = Date.UTC(2026, 10, 27, 12, 0, 0);
  const key = base32Decode(secret);
  expect(verifyTotp(secret, generateTotp(key, now), now)).toBe(true);
  expect(verifyTotp(secret, generateTotp(key, now - 30_000), now)).toBe(true);
  expect(verifyTotp(secret, generateTotp(key, now - 90_000), now)).toBe(false);
  expect(verifyTotp(secret, 'abcdef', now)).toBe(false);
});

test('otpauthUri tem emissor e segredo', () => {
  expect(otpauthUri('ABC')).toBe(
    'otpauth://totp/Sefer:sefer?secret=ABC&issuer=Sefer&algorithm=SHA1&digits=6&period=30',
  );
});

test('hash de senha argon2', async () => {
  const hash = await hashPassword('senha-muito-forte');
  expect(hash).toMatch(/^\$argon2id\$/);
  expect(await verifyPassword(hash, 'senha-muito-forte')).toBe(true);
  expect(await verifyPassword(hash, 'outra')).toBe(false);
});
