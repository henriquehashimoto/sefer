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

test('grafo local no painel direito, grafo global, nós não criados, filtros e grupos persistidos', async ({
  page,
}) => {
  await authenticate(page);

  // #5: Grafo local aparece no painel direito e permite alterar profundidade
  await expect(page.getByTestId('local-graph-canvas')).toBeVisible();
  const depth2 = page.getByRole('button', { name: 'Profundidade 2' });
  await depth2.click();
  await expect(depth2).toHaveAttribute('aria-pressed', 'true');

  // #2: Adiciona um link para nota não criada e aguarda salvar
  await page.locator('.cm-content').click();
  await page.keyboard.press('End');
  await page.keyboard.type('\nVer [[Nota Fantasma Grafo]]');
  await expect(page.getByTestId('save-status')).toHaveText('Salvo', { timeout: 5000 });

  // #1: Abre o Grafo global na barra lateral
  await page.getByRole('button', { name: 'Grafo', exact: true }).click();
  await expect(page.getByTestId('global-graph-canvas')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Centralizar grafo' })).toBeVisible();

  // #2 + #3: Contadores refletem 4 notas (3 existentes + 1 não criada) e toggle oculta a não criada
  const stats = page.getByTestId('graph-stats');
  await expect(stats).toContainText('4 notas');

  const unresolvedToggle = page.getByLabel('Mostrar notas não criadas');
  await unresolvedToggle.uncheck();
  await expect(stats).toContainText('3 notas');

  // #3: Filtros por busca, pasta e tag atualizam o contador em tempo real
  const searchInput = page.getByLabel('Filtrar notas no grafo');
  await searchInput.fill('Sefer');
  await expect(stats).toContainText('2 notas');
  await searchInput.fill('');

  await page.getByLabel('Filtrar por pasta').selectOption('Projetos');
  await expect(stats).toContainText('1 nota');
  await page.getByLabel('Filtrar por pasta').selectOption('');

  await page.getByLabel('Filtrar por tag').selectOption('sefer');
  await expect(stats).toContainText('2 notas');
  await page.getByLabel('Filtrar por tag').selectOption('');

  // Recolher e reabrir painel flutuante
  await page.getByRole('button', { name: 'Recolher controles do grafo' }).click();
  await page.getByRole('button', { name: 'Abrir controles do grafo' }).click();

  // #4: Adicionar grupo de cor e confirmar persistência após reload
  await page.getByRole('button', { name: 'Novo grupo' }).click();
  const ruleInput = page.getByLabel('Regra do grupo 1');
  await ruleInput.fill('tag:sefer');

  await page.reload();
  await page.getByRole('button', { name: 'Grafo', exact: true }).click();
  await expect(page.getByLabel('Regra do grupo 1')).toHaveValue('tag:sefer');
});
