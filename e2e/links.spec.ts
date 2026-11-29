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

const pad = (n: number) => String(n).padStart(2, '0');

function localToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function anotherDayInCurrentMonth(): string {
  const now = new Date();
  const day = now.getDate() === 10 ? 11 : 10;
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(day)}`;
}

test.use({ viewport: { width: 1280, height: 1100 } });

test.beforeEach(async ({ request }) => {
  await request.post(`${E2E_GOOGLE_URL}/__control`, { data: { reset: true, mode: 'ok' } });
});

test('nota por evento, daily notes pelo mini calendário, template customizado e notas de eventos no grafo', async ({
  page,
}) => {
  const today = localToday();
  const otherDay = anotherDayInCurrentMonth();

  // 1. Nota por evento: criar pelo Calendário, editar, reabrir pela aba Agenda
  await openConnectedCalendar(page);
  const calendar = page.getByTestId('calendar');
  await expect(calendar.getByText('Reunião de equipe')).toBeVisible();

  await calendar.getByText('Reunião de equipe').click();
  const editDialog = page.getByRole('dialog', { name: 'Editar evento' });
  await expect(editDialog).toBeVisible();
  await editDialog.getByRole('button', { name: 'Criar nota' }).click();

  await expect(page.getByTestId('markdown-editor')).toBeVisible();
  await expect(page.getByTestId('event-note-badge')).toBeVisible();

  // Inspeciona o frontmatter e o wikilink da daily note no modo fonte
  await page.getByRole('button', { name: 'Modo fonte' }).click();
  const editorContent = page.locator('.cm-content');
  await expect(editorContent).toContainText('event: reuniao');
  await expect(editorContent).toContainText(`[[Daily/${today}|${today}]]`);

  // Edita a nota do evento e aguarda salvamento automático
  await editorContent.click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('\nDecisaoReuniaoE2E');
  await expect(page.getByTestId('save-status')).toHaveText('Salvo', { timeout: 5000 });
  await page.getByRole('button', { name: 'Live preview' }).click();

  // Abre a aba Agenda pelo badge de evento e reabre a nota existente pelo botão "Abrir nota"
  await page.getByTestId('event-note-badge').click();
  await expect(page.getByRole('tab', { name: 'Agenda' })).toHaveAttribute('aria-selected', 'true');
  const dayAgenda = page.getByTestId('day-agenda');
  await expect(dayAgenda.getByText('Reunião de equipe')).toBeVisible();

  // Navega para outra nota para comprovar que "Abrir nota" realmente reabre a nota do evento
  await page.getByRole('button', { name: 'Bem-vindo', exact: true }).first().click();
  await expect(page.getByTestId('event-note-badge')).toHaveCount(0);

  await dayAgenda.getByText('Reunião de equipe').click();
  const agendaDialog = page.getByRole('dialog', { name: 'Editar evento' });
  await expect(agendaDialog.getByRole('button', { name: 'Abrir nota' })).toBeVisible();
  await agendaDialog.getByRole('button', { name: 'Abrir nota' }).click();
  await expect(page.getByTestId('event-note-badge')).toBeVisible();
  await expect(editorContent).toContainText('DecisaoReuniaoE2E');

  // 2. Daily note pelo Mini Calendário com Google conectado
  const miniCalendar = page.getByTestId('mini-calendar');
  const todayCell = miniCalendar.getByRole('button', { name: `Nota diária ${today}` });
  await todayCell.click();

  await page.getByRole('button', { name: 'Modo fonte' }).click();
  await expect(editorContent).toContainText(`# ${today}`);
  await expect(editorContent).toContainText('Feriado');
  await expect(editorContent).toContainText('Academia');
  await expect(editorContent).toContainText(
    `[[Eventos/${today} - Reunião de equipe|Reunião de equipe]]`,
  );

  // Edita a daily note, salva e confirma preservação ao clicar de novo no mesmo dia
  await editorContent.click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('\nResumoDailyE2E');
  await expect(page.getByTestId('save-status')).toHaveText('Salvo', { timeout: 5000 });
  await expect(todayCell).toHaveAttribute('data-has-note', 'true');

  await page.getByRole('button', { name: 'Bem-vindo', exact: true }).first().click();
  await todayCell.click();
  await expect(editorContent).toContainText('ResumoDailyE2E');
  await page.getByRole('button', { name: 'Live preview' }).click();

  // 3. Template customizado nas Configurações + daily note sem Google conectado
  await page.getByRole('button', { name: 'Configurações' }).click();
  const settingsDialog = page.getByRole('dialog', { name: 'Configurações' });
  await expect(settingsDialog).toBeVisible();
  const templateField = settingsDialog.getByLabel('Template da nota diária');
  await expect(templateField).toBeEnabled();
  await templateField.fill('# Diário {{date}}\n\nEventos:\n{{events}}\n\n## Reflexão\n');
  await settingsDialog.getByRole('button', { name: 'Salvar template' }).click();
  await settingsDialog.getByRole('button', { name: 'Fechar' }).click();

  // Desconecta o Google e cria daily note em outro dia do mês pelo Mini Calendário
  await page.getByRole('button', { name: 'Calendário' }).click();
  await page.getByRole('button', { name: 'Desconectar' }).click();
  await expect(page.getByRole('button', { name: 'Conectar Google Agenda' })).toBeVisible();

  await page.getByRole('button', { name: 'Notas', exact: true }).click();
  await expect(miniCalendar).toBeVisible();
  const otherDayCell = miniCalendar.getByRole('button', { name: `Nota diária ${otherDay}` });
  await otherDayCell.click();

  await page.getByRole('button', { name: 'Modo fonte' }).click();
  await expect(editorContent).toContainText(`# Diário ${otherDay}`);
  await expect(editorContent).toContainText('- Nenhum evento agendado.');
  await expect(editorContent).toContainText('## Reflexão');
  await expect(otherDayCell).toHaveAttribute('data-has-note', 'true');

  // 4. Notas de evento no Grafo (filtro Mostrar notas de eventos)
  await page.getByRole('button', { name: 'Grafo', exact: true }).click();
  await expect(page.getByTestId('global-graph-canvas')).toBeVisible();
  const stats = page.getByTestId('graph-stats');
  await expect(stats).toBeVisible();
  const initialStats = (await stats.textContent()) ?? '';
  const match = /^(\d+) nota/.exec(initialStats);
  expect(match).not.toBeNull();
  const initialCount = Number(match?.[1]);
  expect(initialCount).toBeGreaterThan(1);

  const eventFilter = page.getByLabel('Mostrar notas de eventos');
  await expect(eventFilter).toBeChecked();
  await eventFilter.uncheck();
  await expect(stats).toContainText(`${initialCount - 1} `);

  await eventFilter.check();
  await expect(stats).toHaveText(initialStats);
});
