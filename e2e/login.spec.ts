import { expect, type Page, test } from '@playwright/test';
import { base32Decode, generateTotp } from '../apps/server/src/auth/totp.ts';
import { E2E_PASSWORD, E2E_SECRET } from './constants.ts';

const code = (offsetMs = 0) => generateTotp(base32Decode(E2E_SECRET), Date.now() + offsetMs);

async function login(page: Page, totp: string) {
  await page.goto('/');
  await page.getByLabel('Senha').fill(E2E_PASSWORD);
  await page.getByLabel('Código 2FA').fill(totp);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

test('login, sessão persiste no reload, logout volta ao login', async ({ page }) => {
  await login(page, code());
  const heading = page.getByRole('heading', { name: 'Bem-vindo ao Sefer' });
  await expect(heading).toBeVisible();
  await page.reload();
  await expect(heading).toBeVisible();
  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible();
});

test('código errado mostra erro', async ({ page }) => {
  await login(page, code(-10 * 60_000));
  await expect(page.getByRole('alert')).toHaveText('Senha ou código inválidos.');
});
