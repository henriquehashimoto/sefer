/// <reference lib="dom" />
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

// Fração de pixels do canvas iguais ao fundo do container. Um grafo saudável é quase todo
// fundo com alguns nós; um nó gigante pintando tudo (bug #21) dá fração perto de zero.
async function backgroundShare(page: Page, testId: string): Promise<number> {
  const canvas = page.getByTestId(testId);
  const png = (await canvas.screenshot()).toString('base64');
  const bg = await canvas.evaluate((el) => getComputedStyle(el).backgroundColor);
  return page.evaluate(
    async ({ png, bg }) => {
      const [r = 0, g = 0, b = 0] = (bg.match(/\d+/g) ?? []).map(Number);
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const ctx = Object.assign(document.createElement('canvas'), {
        width: img.width,
        height: img.height,
      }).getContext('2d');
      if (!ctx) throw new Error('2d context indisponível');
      ctx.drawImage(img, 0, 0);
      const px = ctx.getImageData(0, 0, img.width, img.height).data;
      let same = 0;
      for (let i = 0; i < px.length; i += 4) {
        const d =
          Math.abs((px[i] ?? 0) - r) +
          Math.abs((px[i + 1] ?? 0) - g) +
          Math.abs((px[i + 2] ?? 0) - b);
        if (d < 12) same++;
      }
      return same / (px.length / 4);
    },
    { png, bg },
  );
}

async function expectGraphDrawn(page: Page, testId: string) {
  await expect(page.getByTestId(testId)).toBeVisible();
  // O WebGL pinta no próximo frame: repete até o canvas ter fundo e algum nó
  await expect(async () => {
    const share = await backgroundShare(page, testId);
    expect(share).toBeGreaterThan(0.6);
    expect(share).toBeLessThan(0.999);
  }).toPass({ timeout: 5000 });
}

test('grafos local e global desenham nós em tamanho legível em cada cenário (#21)', async ({
  page,
}) => {
  await authenticate(page);
  await expectGraphDrawn(page, 'local-graph-canvas');

  await page.getByRole('button', { name: 'Profundidade 3' }).click();
  await expectGraphDrawn(page, 'local-graph-canvas');

  await page.getByRole('button', { name: 'Grafo local' }).click();
  await page.getByRole('button', { name: 'Grafo local' }).click();
  await expectGraphDrawn(page, 'local-graph-canvas');

  await page.getByRole('tab', { name: 'Agenda' }).click();
  await page.getByRole('tab', { name: 'Backlinks' }).click();
  await expectGraphDrawn(page, 'local-graph-canvas');

  await page.getByRole('button', { name: 'Sefer', exact: true }).click();
  await expect(page.getByTestId('markdown-editor')).toContainText('Sefer');
  await expectGraphDrawn(page, 'local-graph-canvas');

  await page.emulateMedia({ colorScheme: 'dark' });
  await expectGraphDrawn(page, 'local-graph-canvas');

  await page.getByRole('button', { name: 'Grafo', exact: true }).click();
  await expectGraphDrawn(page, 'global-graph-canvas');
});

test('grafo local no painel direito, grafo global, nós não criados, filtros, órfãos e grupos persistidos', async ({
  page,
}) => {
  await authenticate(page);

  // #5: Grafo local aparece no painel direito, recolhe/expande e altera profundidade
  await expect(page.getByTestId('local-graph-canvas')).toBeVisible();
  const depth2 = page.getByRole('button', { name: 'Profundidade 2' });
  await depth2.click();
  await expect(depth2).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Grafo local' }).click();
  await expect(page.getByTestId('local-graph-canvas')).toHaveCount(0);
  await page.getByRole('button', { name: 'Grafo local' }).click();
  await expect(page.getByTestId('local-graph-canvas')).toBeVisible();

  // #5 auto-refresh + #3 órfão: cria uma nota isolada (sem conexões no grafo local), depois adiciona link
  await page.getByRole('button', { name: 'Abrir rápido' }).click();
  await page.getByLabel('Ir para nota').fill('Nota Isolada E2E');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('local-graph-empty')).toBeVisible();

  await page.locator('.cm-content').click();
  await page.keyboard.press('End');
  await page.keyboard.type('\nVer [[Nota Fantasma Grafo]]');
  await expect(page.getByTestId('save-status')).toHaveText('Salvo', { timeout: 5000 });
  // Após salvar o link, o grafo local recarrega automaticamente e passa a exibir o canvas
  await expect(page.getByTestId('local-graph-canvas')).toBeVisible();

  // #1: Abre o Grafo global na barra lateral e testa controles de câmera
  await page.getByRole('button', { name: 'Grafo', exact: true }).click();
  await expect(page.getByTestId('global-graph-canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Aproximar grafo' }).click();
  await page.getByRole('button', { name: 'Afastar grafo' }).click();
  await page.getByRole('button', { name: 'Centralizar grafo' }).click();

  // #2 + #3: 3 fixtures (3 conexões desduplicadas) + Nota Isolada E2E + Nota Fantasma Grafo = 5 notas · 4 conexões
  const stats = page.getByTestId('graph-stats');
  await expect(stats).toHaveText('5 notas · 4 conexões');

  // Ocultar notas não criadas remove Nota Fantasma Grafo -> 4 notas · 3 conexões
  await page.getByLabel('Mostrar notas não criadas').uncheck();
  await expect(stats).toHaveText('4 notas · 3 conexões');

  // Ocultar órfãos também remove Nota Isolada E2E (que ficou sem conexões) -> 3 notas · 3 conexões
  await page.getByLabel('Mostrar órfãos').uncheck();
  await expect(stats).toHaveText('3 notas · 3 conexões');
  await page.getByLabel('Mostrar órfãos').check();

  // Filtros por busca, pasta e tag
  const searchInput = page.getByLabel('Filtrar notas no grafo');
  await searchInput.fill('Sefer');
  await expect(stats).toHaveText('2 notas · 1 conexão');
  await searchInput.fill('');

  await page.getByLabel('Filtrar por pasta').selectOption('Projetos');
  await expect(stats).toHaveText('1 nota · 0 conexões');
  await page.getByLabel('Filtrar por pasta').selectOption('');

  await page.getByLabel('Filtrar por tag').selectOption('sefer');
  await expect(stats).toHaveText('2 notas · 1 conexão');
  await page.getByLabel('Filtrar por tag').selectOption('');

  // Recolher e reabrir painel flutuante
  await page.getByRole('button', { name: 'Recolher controles do grafo' }).click();
  await page.getByRole('button', { name: 'Abrir controles do grafo' }).click();

  // #4: Adicionar 2 grupos, reordenar, remover e confirmar persistência após reload
  await page.getByRole('button', { name: 'Novo grupo' }).click();
  await page.getByLabel('Regra do grupo 1').fill('path:Projetos');
  await page.getByRole('button', { name: 'Novo grupo' }).click();
  await page.getByLabel('Regra do grupo 2').fill('tag:sefer');
  await page.getByRole('button', { name: 'Subir grupo 2' }).click();
  await expect(page.getByLabel('Regra do grupo 1')).toHaveValue('tag:sefer');
  await Promise.all([
    page.waitForResponse(
      (res) => res.url().endsWith('/api/settings') && res.request().method() === 'PUT',
    ),
    page.getByRole('button', { name: 'Remover grupo 2' }).click(),
  ]);

  // Limpa localStorage para provar que os grupos persistem em .sefer/settings.json no vault
  await page.evaluate('window.localStorage.clear()');
  await page.reload();
  await page.getByRole('button', { name: 'Grafo', exact: true }).click();
  await expect(page.getByLabel('Regra do grupo 1')).toHaveValue('tag:sefer');
});
