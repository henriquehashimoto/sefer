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

async function box(locator: ReturnType<Page['locator']>) {
  const b = await locator.boundingBox();
  if (!b) throw new Error('elemento sem caixa');
  return b;
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 });
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
}

const canvasHash = (page: Page, file: string) =>
  page.request
    .get(`/api/canvas?path=${encodeURIComponent(file)}`)
    .then(async (res) => ((await res.json()) as { hash: string }).hash);

const savedCanvas = (page: Page, file: string) =>
  page.request.get(`/api/canvas?path=${encodeURIComponent(file)}`).then(async (res) => {
    if (!res.ok()) return null;
    return JSON.parse(((await res.json()) as { content: string }).content) as {
      nodes: { type: string; text?: string; file?: string; x: number }[];
      edges: { label?: string; color?: string; fromSide?: string; toSide?: string }[];
    };
  });

test('canvas: criar, cards de texto e de nota, seta, persistir, abrir nota, renomear e excluir', async ({
  page,
}) => {
  let promptAnswer = '';
  page.on('dialog', (d) => void (d.type() === 'prompt' ? d.accept(promptAnswer) : d.accept()));
  await authenticate(page);

  // Criar o canvas pela árvore
  promptAnswer = 'Fluxo E2E';
  await page.getByRole('button', { name: 'Novo canvas' }).click();
  const board = page.getByTestId('canvas-board');
  await expect(board).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fluxo E2E', exact: true })).toBeVisible();

  // Dois cards de texto: o primeiro é arrastado para a esquerda antes de criar o segundo
  await page.getByRole('button', { name: 'Novo card de texto' }).click();
  await page.keyboard.press('Escape'); // o card novo nasce em edição; o arrasto precisa do corpo livre
  const first = page.locator('.react-flow__node').first();
  const start = await box(first);
  await drag(
    page,
    { x: start.x + start.width / 2, y: start.y + start.height / 2 },
    { x: start.x + start.width / 2 - 300, y: start.y + start.height / 2 },
  );
  await first.getByRole('button', { name: 'Card de texto' }).dblclick();
  await first.getByLabel('Editar texto do card').fill('Início do **fluxo**');
  await board.locator('.react-flow__pane').click({ position: { x: 900, y: 620 } });
  await expect(first.locator('strong')).toHaveText('fluxo');

  await page.getByRole('button', { name: 'Novo card de texto' }).click();
  const second = page.locator('.react-flow__node').nth(1);
  await second.getByLabel('Editar texto do card').fill('Decisão');
  await board.locator('.react-flow__pane').click({ position: { x: 900, y: 620 } });

  // Afasta o segundo card (nasce no centro, sobreposto ao primeiro) para os encaixes ficarem livres
  const placed = await box(second);
  await drag(
    page,
    { x: placed.x + placed.width * 0.85, y: placed.y + placed.height / 2 },
    { x: placed.x + placed.width * 0.85 + 260, y: placed.y + placed.height / 2 },
  );

  // Seta do lado direito do primeiro ao lado esquerdo do segundo, com rótulo e cor
  const from = await box(first.locator('.react-flow__handle-right'));
  const to = await box(second.locator('.react-flow__handle-left'));
  await drag(
    page,
    { x: from.x + from.width / 2, y: from.y + from.height / 2 },
    { x: to.x + to.width / 2, y: to.y + to.height / 2 },
  );
  // Soltar sobre um encaixe existente só liga os dois cards, sem criar um terceiro
  await expect(board.locator('.react-flow__node')).toHaveCount(2);
  await expect(board.locator('.react-flow__edge')).toHaveCount(1);
  // Enquadra tudo e clica no meio da seta
  await board.getByRole('button', { name: 'fit view' }).click();
  const line = await box(board.locator('.react-flow__edge-path').first());
  await page.mouse.click(line.x + line.width / 2, line.y + line.height / 2);
  await page.getByLabel('Rótulo da seta').fill('depois');
  // Simula Safari (clicar num botão não dispara blur no input): mudar a cor separa os passos de desfazer
  await page.getByRole('button', { name: 'Cor 4' }).dispatchEvent('click');
  await page.getByLabel('Rótulo da seta').fill('depois!');
  await board.locator('.react-flow__pane').click({ position: { x: 900, y: 620 } });
  await page.keyboard.press('Control+z');
  await expect(board.locator('.react-flow__edge-textwrapper')).toContainText(/^depois$/);
  await page.keyboard.press('Control+z'); // desfaz a cor
  await page.keyboard.press('Control+Shift+z'); // refaz a cor para seguir com rótulo "depois" e cor "4"
  await expect(board.locator('.react-flow__edge-textwrapper')).toContainText('depois');

  // Card de nota pelo seletor
  await page.getByRole('button', { name: 'Adicionar nota' }).click();
  await page.getByLabel('Ir para nota').fill('Bem-vindo');
  await page.keyboard.press('Enter');
  await expect(board.getByRole('button', { name: /Abrir nota/ })).toBeVisible();

  // Persistiu no arquivo
  await expect
    .poll(async () => {
      const doc = await savedCanvas(page, 'Fluxo E2E.canvas');
      return doc && [doc.nodes.map((n) => n.type).sort(), doc.edges[0]?.label, doc.edges[0]?.color];
    })
    .toEqual([['file', 'text', 'text'], 'depois', '4']);

  // Recarregar e reabrir pela árvore
  const hashBefore = await canvasHash(page, 'Fluxo E2E.canvas');
  await page.reload();
  await expect(page.getByTestId('markdown-editor')).toBeVisible();
  await page.getByRole('button', { name: 'Fluxo E2E', exact: true }).click();
  await expect(board.getByText('Decisão')).toBeVisible();
  await expect(board.locator('.react-flow__edge-textwrapper')).toContainText('depois');

  // Só abrir (com o React Flow medindo os cards) não pode reescrever o arquivo
  await page.waitForTimeout(1500);
  expect(await canvasHash(page, 'Fluxo E2E.canvas')).toBe(hashBefore);

  // Duplo clique no card de nota abre a nota no editor
  await board.getByRole('button', { name: /Abrir nota/ }).dblclick();
  await expect(page.getByTestId('markdown-editor')).toBeVisible();

  // Renomear e excluir pela árvore
  promptAnswer = 'Fluxo renomeado';
  await page.getByRole('button', { name: 'Renomear Fluxo E2E' }).click({ force: true });
  await expect(page.getByRole('button', { name: 'Fluxo renomeado', exact: true })).toBeVisible();
  expect(await savedCanvas(page, 'Fluxo E2E.canvas')).toBeNull();

  await page.getByRole('button', { name: 'Excluir Fluxo renomeado' }).click({ force: true });
  await expect(page.getByRole('button', { name: 'Fluxo renomeado', exact: true })).toHaveCount(0);
  expect(await savedCanvas(page, 'Fluxo renomeado.canvas')).toBeNull();
});

test('canvas: duplo clique no fundo cria um card em edição sob o ponteiro', async ({ page }) => {
  page.on('dialog', (d) => void d.accept(`Duplo clique ${Date.now()}`));
  await authenticate(page);
  await page.getByRole('button', { name: 'Novo canvas' }).click();
  const board = page.getByTestId('canvas-board');
  await expect(board).toBeVisible();

  const pane = await box(board.locator('.react-flow__pane'));
  const at = { x: pane.x + 300, y: pane.y + 200 };
  await page.mouse.dblclick(at.x, at.y);

  const card = page.locator('.react-flow__node').first();
  await expect(card.getByLabel('Editar texto do card')).toBeFocused();
  const b = await box(card);
  expect(Math.abs(b.x + b.width / 2 - at.x)).toBeLessThan(4);
  expect(Math.abs(b.y + b.height / 2 - at.y)).toBeLessThan(4);
});

test('canvas: Ctrl+Z devolve o card arrastado à posição anterior e Ctrl+Shift+Z refaz', async ({
  page,
}) => {
  const name = `Desfazer ${Date.now()}`;
  page.on('dialog', (d) => void d.accept(name));
  await authenticate(page);
  await page.getByRole('button', { name: 'Novo canvas' }).click();
  await expect(page.getByTestId('canvas-board')).toBeVisible();

  await page.getByRole('button', { name: 'Novo card de texto' }).click();
  await page.keyboard.press('Escape'); // sai da edição; o corpo do card fica livre para arrastar
  const xOf = async () => (await savedCanvas(page, `${name}.canvas`))?.nodes[0]?.x;
  await expect.poll(xOf).not.toBeUndefined();
  const x0 = (await xOf()) as number;

  const b = await box(page.locator('.react-flow__node').first());
  const center = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await drag(page, center, { x: center.x + 200, y: center.y });
  await expect.poll(xOf).toBeGreaterThan(x0 + 100);
  const moved = (await xOf()) as number;

  await page.keyboard.press('Control+z');
  await expect.poll(xOf).toBe(x0);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(xOf).toBe(moved);
});

test('canvas: soltar a seta no vazio cria um card ligado e em edição; Ctrl+Z desfaz os dois', async ({
  page,
}) => {
  const name = `Seta solta ${Date.now()}`;
  page.on('dialog', (d) => void d.accept(name));
  await authenticate(page);
  await page.getByRole('button', { name: 'Novo canvas' }).click();
  await expect(page.getByTestId('canvas-board')).toBeVisible();

  await page.getByRole('button', { name: 'Novo card de texto' }).click();
  await page.keyboard.press('Escape');
  const source = page.locator('.react-flow__node').first();
  const handle = await box(source.locator('.react-flow__handle-right'));
  const from = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
  const drop = { x: from.x + 320, y: from.y + 80 };
  await drag(page, from, drop);

  const created = page.locator('.react-flow__node').nth(1);
  await expect(created.getByLabel('Editar texto do card')).toBeFocused();
  // A ponta da seta (lado esquerdo do card novo) cai sob o ponteiro
  const b = await box(created);
  expect(Math.abs(b.x - drop.x)).toBeLessThan(4);
  expect(Math.abs(b.y + b.height / 2 - drop.y)).toBeLessThan(4);

  const file = `${name}.canvas`;
  await expect
    .poll(async () => {
      const doc = await savedCanvas(page, file);
      return doc && [doc.nodes.length, doc.edges[0]?.fromSide, doc.edges[0]?.toSide];
    })
    .toEqual([2, 'right', 'left']);

  await page.keyboard.press('Escape'); // sai da edição
  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => {
      const doc = await savedCanvas(page, file);
      return doc && [doc.nodes.length, doc.edges.length];
    })
    .toEqual([1, 0]);
});
