import { expect, type Page, test } from '@playwright/test';
import { base32Decode, generateTotp } from '../apps/server/src/auth/totp.ts';
import { E2E_PASSWORD, E2E_SECRET } from './constants.ts';

async function authenticate(page: Page) {
  await page.goto('/');
  await page.getByLabel('Senha').fill(E2E_PASSWORD);
  await page.getByLabel('Código 2FA').fill(generateTotp(base32Decode(E2E_SECRET), Date.now()));
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByTestId('markdown-editor')).toBeVisible();
}

test('temas, claro/escuro, upload de tema e snippets CSS aplicam ao vivo no body e persistem após reload', async ({
  page,
}) => {
  await authenticate(page);

  await page.getByRole('button', { name: 'Configurações' }).click();
  await expect(page.getByRole('dialog', { name: 'Configurações' })).toBeVisible();

  // #6: Modo escuro e claro (verificando no body para garantir herança sem shadowing)
  await page.getByRole('button', { name: 'Escuro' }).click();
  await expect(page.locator('html')).toHaveClass(/theme-dark/);
  await expect(page.locator('body')).toHaveCSS('--background-primary', '#1a1917');

  await page.reload();
  await expect(page.locator('html')).toHaveClass(/theme-dark/);

  await page.getByRole('button', { name: 'Configurações' }).click();
  await expect(page.getByRole('button', { name: 'Escuro' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.getByRole('button', { name: 'Claro' }).click();
  await expect(page.locator('html')).toHaveClass(/theme-light/);
  await expect(page.locator('body')).toHaveCSS('--background-primary', '#fbf9f4');

  // #7: Selecionar tema customizado da fixture (.sefer/themes/floresta.css), persistir e importar novo tema .css
  await page.getByRole('button', { name: 'floresta', exact: true }).click();
  await expect(page.locator('body')).toHaveCSS('--background-primary', '#f2f6f1');
  await expect(page.locator('body')).toHaveCSS('--interactive-accent', '#2d6a4f');

  await page.reload();
  await expect(page.locator('body')).toHaveCSS('--background-primary', '#f2f6f1');

  await page.getByRole('button', { name: 'Configurações' }).click();
  await page.getByLabel('Importar arquivo de tema CSS').setInputFiles({
    name: 'oceano.css',
    mimeType: 'text/css',
    buffer: Buffer.from(
      '.theme-light { --background-primary: #eef5fb; --interactive-accent: #0369a1; }',
    ),
  });
  await expect(page.locator('body')).toHaveCSS('--background-primary', '#eef5fb');
  await expect(page.locator('body')).toHaveCSS('--interactive-accent', '#0369a1');
  await page.getByRole('button', { name: 'Excluir tema oceano' }).click();
  await expect(page.locator('body')).toHaveCSS('--background-primary', '#fbf9f4');

  // #8: Ativar snippet da fixture (leitura-ampla), criar snippet que sobrescreve tema floresta no body e persistir
  await page.getByLabel('Ativar snippet leitura-ampla').check();
  await expect(page.locator('body')).toHaveCSS('--file-line-width', '58rem');

  await page.getByRole('button', { name: 'floresta', exact: true }).click();
  await expect(page.locator('body')).toHaveCSS('--interactive-accent', '#2d6a4f');

  await page.getByRole('button', { name: 'Novo snippet' }).click();
  await page.getByLabel('Nome do snippet').fill('destaque-azul');
  await page
    .getByLabel('CSS do snippet')
    .fill(':root.theme-light { --interactive-accent: #1d4ed8; }');
  await page.getByRole('button', { name: 'Salvar snippet' }).click();
  await expect(page.locator('body')).toHaveCSS('--interactive-accent', '#1d4ed8');

  await page.reload();
  await expect(page.locator('body')).toHaveCSS('--file-line-width', '58rem');
  await expect(page.locator('body')).toHaveCSS('--interactive-accent', '#1d4ed8');

  await page.getByRole('button', { name: 'Configurações' }).click();
  await page.getByRole('button', { name: 'Excluir snippet destaque-azul' }).click();
  await expect(page.locator('body')).toHaveCSS('--interactive-accent', '#2d6a4f');
});
