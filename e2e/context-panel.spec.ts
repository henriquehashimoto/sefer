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

const panel = (page: Page) => page.getByRole('complementary', { name: 'Painel de contexto' });
const edge = (page: Page) => page.getByRole('separator', { name: 'Redimensionar painel direito' });

async function panelWidth(page: Page): Promise<number> {
  const box = await panel(page).boundingBox();
  if (!box) throw new Error('painel de contexto não está visível');
  return Math.round(box.width);
}

// Arrasta a borda esquerda do painel `dx` pixels (negativo = alarga o painel)
async function dragEdge(page: Page, dx: number) {
  const box = await edge(page).boundingBox();
  if (!box) throw new Error('borda do painel não está visível');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y, { steps: 4 });
  await page.mouse.move(x + dx, y, { steps: 4 });
  await page.mouse.up();
}

test('painel direito: arrastar a borda muda a largura, com limites, persistência e reset (#22)', async ({
  page,
}) => {
  await authenticate(page);
  expect(await panelWidth(page)).toBe(256);

  await dragEdge(page, -100);
  expect(await panelWidth(page)).toBe(356);
  await expect(edge(page)).toHaveAttribute('aria-valuenow', '356');

  // Limites: 240px a 560px
  await dragEdge(page, -1000);
  expect(await panelWidth(page)).toBe(560);
  await dragEdge(page, 1000);
  expect(await panelWidth(page)).toBe(240);

  // A largura sobrevive a um reload
  await dragEdge(page, -60);
  expect(await panelWidth(page)).toBe(300);
  await page.reload();
  await expect(panel(page)).toBeVisible();
  expect(await panelWidth(page)).toBe(300);

  // Duplo clique volta ao padrão
  await edge(page).dblclick();
  expect(await panelWidth(page)).toBe(256);
});

test('painel direito: borda acessível e redimensionável pelo teclado (#22)', async ({ page }) => {
  await authenticate(page);
  const separator = edge(page);
  await expect(separator).toHaveAttribute('aria-orientation', 'vertical');
  await expect(separator).toHaveAttribute('aria-valuemin', '240');
  await expect(separator).toHaveAttribute('aria-valuemax', '560');
  await expect(separator).toHaveAttribute('aria-valuenow', '256');

  await separator.focus();
  await page.keyboard.press('ArrowLeft');
  expect(await panelWidth(page)).toBe(272);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  expect(await panelWidth(page)).toBe(272);
  await expect(separator).toHaveAttribute('aria-valuenow', '272');

  // Não passa dos limites pelo teclado
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowRight');
  expect(await panelWidth(page)).toBe(240);
});

test('painel direito: grafo local e agenda acompanham a nova largura (#22)', async ({ page }) => {
  await authenticate(page);
  await dragEdge(page, -200);
  expect(await panelWidth(page)).toBe(456);

  // O canvas do grafo local preenche o container novo, sem faixas vazias
  const container = page.getByTestId('local-graph-canvas');
  await expect(container).toBeVisible();
  await expect
    .poll(async () => {
      const outer = await container.boundingBox();
      const stage = await container.locator('canvas.sigma-stage').boundingBox();
      return outer && stage ? Math.abs(outer.width - stage.width) : Number.POSITIVE_INFINITY;
    })
    .toBeLessThanOrEqual(1);

  // Na largura mínima, nenhuma aba tem rolagem horizontal
  await dragEdge(page, 1000);
  expect(await panelWidth(page)).toBe(240);
  for (const tab of ['Backlinks', 'Agenda']) {
    await page.getByRole('tab', { name: tab }).click();
    const overflow = await panel(page).evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow, `rolagem horizontal na aba ${tab}`).toBeLessThanOrEqual(0);
  }
});

test('painel direito: sem localStorage a largura vale só na sessão, sem erro (#22)', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  // Simula janela privada: qualquer acesso ao storage lança
  await page.addInitScript(() => {
    const blocked = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    Storage.prototype.getItem = blocked;
    Storage.prototype.setItem = blocked;
  });
  await page.goto('/');
  await page.getByLabel('Senha').fill(E2E_PASSWORD);
  await page.getByLabel('Código 2FA').fill(generateTotp(base32Decode(E2E_SECRET), Date.now()));
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(panel(page)).toBeVisible();

  await dragEdge(page, -80);
  expect(await panelWidth(page)).toBe(336);
  expect(errors).toEqual([]);
});
