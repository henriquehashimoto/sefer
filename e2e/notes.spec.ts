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

test('editar nota com autosave persiste no reload, cria wikilink, busca, renomeia e exclui', async ({
  page,
}) => {
  await authenticate(page);

  // 1. Abrir Bem-vindo.md (carregada por padrão), editar e validar autosave + persistência
  const content = page.locator('.cm-content');
  await content.click();
  await page.keyboard.press('End');
  await page.keyboard.type('\nLinhaPersistidaE2E');
  await expect(page.getByTestId('save-status')).toHaveText('Salvo', { timeout: 5000 });

  await page.reload();
  await expect(page.locator('.cm-content')).toContainText('LinhaPersistidaE2E');

  // 2. Criar nova nota via Quick Switcher (Cmd/Ctrl+O) e linkar para Bem-vindo
  await page.getByRole('button', { name: 'Abrir rápido' }).click();
  await page.getByLabel('Ir para nota').fill('Nota E2E');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Nota E2E', exact: true }).first()).toBeVisible();

  await page.locator('.cm-content').click();
  await page.keyboard.press('End');
  await page.keyboard.type('\nRelacionada a [[Bem-vindo]] PalavraUnicaBuscaE2E');
  await expect(page.getByTestId('save-status')).toHaveText('Salvo', { timeout: 5000 });

  // 3. Voltar para Bem-vindo e confirmar que Nota E2E aparece nos Backlinks
  await page.getByRole('button', { name: 'Bem-vindo', exact: true }).first().click();
  const backlinksPanel = page.getByLabel('Painel de contexto');
  await expect(backlinksPanel).toContainText('Nota E2E');

  // 4. Buscar pela palavra única no painel de Busca
  await page.getByRole('button', { name: 'Busca', exact: true }).click();
  await page.getByLabel('Buscar nas notas').fill('PalavraUnicaBuscaE2E');
  const searchSidebar = page.locator('aside').first();
  await expect(searchSidebar.getByRole('button', { name: /Nota E2E/ })).toBeVisible();
  await searchSidebar.getByRole('button', { name: /Nota E2E/ }).click();

  // 5. Renomear Projetos/Sefer -> Projetos/SeferApp e verificar que Bem-vindo teve o link atualizado
  await page.getByRole('button', { name: 'Notas', exact: true }).click();
  page.once('dialog', (dialog) => dialog.accept('Projetos/SeferApp'));
  await page.getByRole('button', { name: 'Renomear Sefer' }).click();
  await expect(page.getByRole('button', { name: 'SeferApp', exact: true }).first()).toBeVisible();

  await page.getByRole('button', { name: 'Bem-vindo', exact: true }).first().click();
  // Alterna para Modo fonte para inspecionar o wikilink reescrito [[SeferApp]]
  await page.getByRole('button', { name: 'Modo fonte' }).click();
  await expect(page.locator('.cm-content')).toContainText('[[SeferApp]]');
  await page.getByRole('button', { name: 'Live preview' }).click();

  // 6. Excluir Nota E2E e confirmar que sai da árvore
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Excluir Nota E2E' }).click();
  await expect(page.getByRole('button', { name: 'Nota E2E', exact: true })).toHaveCount(0);
});
