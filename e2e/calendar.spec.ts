import { expect, type Page, test } from '@playwright/test';
import { base32Decode, generateTotp } from '../apps/server/src/auth/totp.ts';
import { E2E_GOOGLE_URL, E2E_PASSWORD, E2E_SECRET } from './constants.ts';

async function authenticate(page: Page) {
  await page.goto('/');
  await page.getByLabel('Senha').fill(E2E_PASSWORD);
  await page.getByLabel('Código 2FA').fill(generateTotp(base32Decode(E2E_SECRET), Date.now()));
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByTestId('markdown-editor')).toBeVisible();
}

async function openConnectedCalendar(page: Page) {
  await authenticate(page);
  await page.getByRole('button', { name: 'Calendário' }).click();
  const disconnect = page.getByRole('button', { name: 'Desconectar' });
  const connectButton = page.getByRole('button', { name: 'Conectar Google Agenda' });
  await expect(disconnect.or(connectButton)).toBeVisible();
  if (await connectButton.isVisible()) await connectButton.click();
  await expect(page.getByText('Conectado como eu@example.com')).toBeVisible();
}

test.beforeEach(async ({ request }) => {
  await request.post(`${E2E_GOOGLE_URL}/__control`, { data: { reset: true, mode: 'ok' } });
});

test('conecta e desconecta a conta Google pelo OAuth', async ({ page }) => {
  await openConnectedCalendar(page);
  await expect(page).toHaveURL(/\/$/);

  await page.getByRole('button', { name: 'Desconectar' }).click();
  await expect(page.getByRole('button', { name: 'Conectar Google Agenda' })).toBeVisible();
});
