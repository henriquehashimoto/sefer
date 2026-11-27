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

test('mostra os eventos nas visões de mês, semana e dia e oculta uma agenda', async ({ page }) => {
  await openConnectedCalendar(page);
  const calendar = page.getByTestId('calendar');
  await expect(calendar.getByText('Reunião de equipe')).toBeVisible();
  await expect(calendar.getByText('Feriado')).toBeVisible();

  await page.getByRole('button', { name: 'Semana', exact: true }).click();
  await expect(calendar.locator('.fc-timeGridWeek-view')).toBeVisible();
  await expect(calendar.getByText('Reunião de equipe')).toBeVisible();

  await page.getByRole('button', { name: 'Dia', exact: true }).click();
  await expect(calendar.locator('.fc-timeGridDay-view')).toBeVisible();
  await expect(calendar.getByText('Academia')).toBeVisible();

  await page.getByRole('button', { name: 'Mês', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Trabalho' }).uncheck();
  await expect(calendar.getByText('Reunião de equipe')).toBeHidden();
  await expect(calendar.getByText('Feriado')).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Calendário' }).click();
  await expect(page.getByRole('checkbox', { name: 'Trabalho' })).not.toBeChecked();
  await expect(calendar.getByText('Feriado')).toBeVisible();
  await expect(calendar.getByText('Reunião de equipe')).toBeHidden();

  await page.getByRole('checkbox', { name: 'Trabalho' }).check();
  await expect(calendar.getByText('Reunião de equipe')).toBeVisible();
});

test('com o Google fora do ar mostra o cache desatualizado, e com token revogado pede reconexão', async ({
  page,
  request,
}) => {
  const setMode = (mode: string) => request.post(`${E2E_GOOGLE_URL}/__control`, { data: { mode } });
  await openConnectedCalendar(page);
  const calendar = page.getByTestId('calendar');
  await expect(calendar.getByText('Reunião de equipe')).toBeVisible();

  await setMode('down');
  await page.reload();
  await page.getByRole('button', { name: 'Calendário' }).click();
  await expect(page.getByRole('status')).toContainText('Desatualizado');
  await expect(calendar.getByText('Reunião de equipe')).toBeVisible();

  // O resto do app continua funcionando.
  await page.getByRole('button', { name: 'Notas' }).click();
  await expect(page.getByTestId('markdown-editor')).toBeVisible();

  await setMode('revoked');
  await page.getByRole('button', { name: 'Calendário' }).click();
  await expect(page.getByText('A conexão com o Google expirou ou foi revogada.')).toBeVisible();

  await setMode('ok');
  await page.getByRole('button', { name: 'Reconectar' }).click();
  await expect(page.getByText('Conectado como eu@example.com')).toBeVisible();
  await expect(calendar.getByText('Reunião de equipe')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reconectar' })).toBeHidden();
});

const isoDay = (offsetDays: number) => {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

test('cria eventos clicando num dia e arrastando um intervalo de horário', async ({ page }) => {
  await openConnectedCalendar(page);
  const calendar = page.getByTestId('calendar');

  // Clique num dia (visão de mês) → evento de dia inteiro.
  const day = isoDay(2);
  await calendar.locator(`.fc-daygrid-day[data-date="${day}"] .fc-daygrid-day-frame`).click();
  const dialog = page.getByRole('dialog', { name: 'Novo evento' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Início')).toHaveValue(day);
  await expect(dialog.getByLabel('Fim')).toHaveValue(day);
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Informe um título.');
  await dialog.getByLabel('Título').fill('Aniversário da Ana');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(dialog).toBeHidden();
  await expect(calendar.getByText('Aniversário da Ana')).toBeVisible();

  // Arrastar das 14:00 às 15:30 (visão de semana) → evento com horário.
  await page.getByRole('button', { name: 'Semana', exact: true }).click();
  const today = isoDay(0);
  const column = await calendar.locator(`.fc-timegrid-col[data-date="${today}"]`).boundingBox();
  const from = await calendar.locator('.fc-timegrid-slot-lane[data-time="14:00:00"]').boundingBox();
  const to = await calendar.locator('.fc-timegrid-slot-lane[data-time="15:00:00"]').boundingBox();
  if (!column || !from || !to) throw new Error('grade da semana não renderizou');
  const x = column.x + column.width / 2;
  await page.mouse.move(x, from.y + 2);
  await page.mouse.down();
  await page.mouse.move(x, to.y + to.height - 2, { steps: 8 });
  await page.mouse.up();
  await expect(dialog.getByLabel('Início')).toHaveValue(`${today}T14:00`);
  await expect(dialog.getByLabel('Fim')).toHaveValue(`${today}T15:30`);
  await dialog.getByLabel('Título').fill('Revisão de código');
  await dialog.getByLabel('Agenda').selectOption({ label: 'Trabalho' });
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(calendar.getByText('Revisão de código')).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Calendário' }).click();
  await expect(calendar.getByText('Aniversário da Ana')).toBeVisible();
  await expect(calendar.getByText('Revisão de código')).toBeVisible();
});
