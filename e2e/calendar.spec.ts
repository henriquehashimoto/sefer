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

// Alta o bastante para a grade de horários (a partir das 06:00) caber sem rolar ao arrastar.
test.use({ viewport: { width: 1280, height: 1100 } });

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
  // Evento de dia inteiro de vários dias (pode quebrar em dois segmentos na virada da semana).
  await expect(calendar.getByText('Conferência').first()).toBeVisible();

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

test('move, redimensiona e edita um evento; se o Google recusar, desfaz', async ({
  page,
  request,
}) => {
  await openConnectedCalendar(page);
  const calendar = page.getByTestId('calendar');
  await page.getByRole('button', { name: 'Dia', exact: true }).click();
  const today = isoDay(0);
  const meeting = calendar.locator('.fc-timegrid-event:not(.fc-event-mirror)', {
    hasText: 'Reunião de equipe',
  });
  const slot = async (time: string) => {
    const box = await calendar.locator(`.fc-timegrid-slot-lane[data-time="${time}"]`).boundingBox();
    if (!box) throw new Error(`slot ${time} ausente`);
    return box;
  };
  const dragTo = async (from: { x: number; y: number }, toY: number) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, toY, { steps: 10 });
    await page.mouse.up();
  };
  const expectTimes = async (start: string, end: string) => {
    await meeting.click();
    const dialog = page.getByRole('dialog', { name: 'Editar evento' });
    await expect(dialog.getByLabel('Início')).toHaveValue(`${today}T${start}`);
    await expect(dialog.getByLabel('Fim')).toHaveValue(`${today}T${end}`);
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
  };

  // Mover 10:00 → 13:00.
  const box = await meeting.boundingBox();
  if (!box) throw new Error('evento ausente');
  await dragTo({ x: box.x + box.width / 2, y: box.y + 4 }, (await slot('13:00:00')).y + 4);
  await expectTimes('13:00', '14:00');

  // Redimensionar o fim para 15:00.
  await meeting.hover();
  const resizer = await meeting.locator('.fc-event-resizer-end').boundingBox();
  if (!resizer) throw new Error('alça de redimensionar ausente');
  const lane = await slot('14:30:00');
  await dragTo(
    { x: resizer.x + resizer.width / 2, y: resizer.y + resizer.height / 2 },
    lane.y + lane.height - 2,
  );
  await expectTimes('13:00', '15:00');

  // Editar pelo modal.
  await meeting.click();
  const dialog = page.getByRole('dialog', { name: 'Editar evento' });
  await dialog.getByLabel('Título').fill('Reunião de equipe (remarcada)');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await page.getByRole('button', { name: 'Calendário' }).click();
  await expect(calendar.getByText('Reunião de equipe (remarcada)')).toBeVisible();

  // Google fora do ar: o evento volta para onde estava.
  await page.getByRole('button', { name: 'Dia', exact: true }).click();
  await request.post(`${E2E_GOOGLE_URL}/__control`, { data: { mode: 'down' } });
  const moved = await meeting.boundingBox();
  if (!moved) throw new Error('evento ausente');
  await dragTo({ x: moved.x + moved.width / 2, y: moved.y + 4 }, (await slot('17:00:00')).y + 4);
  await expect(page.getByRole('alert')).toHaveText(
    'O Google não respondeu. Tente de novo em instantes.',
  );
  await expectTimes('13:00', '15:00');
  await page.getByRole('button', { name: 'Fechar aviso' }).click();
  await expect(page.getByRole('alert')).toBeHidden();
});

test('exclui um evento após confirmação e mantém o evento se o Google falhar', async ({
  page,
  request,
}) => {
  await openConnectedCalendar(page);
  const calendar = page.getByTestId('calendar');
  const dialog = page.getByRole('dialog', { name: 'Editar evento' });

  await request.post(`${E2E_GOOGLE_URL}/__control`, { data: { mode: 'down' } });
  page.once('dialog', (d) => void d.accept());
  await calendar.getByText('Reunião de equipe').click();
  await dialog.getByRole('button', { name: 'Excluir' }).click();
  await expect(dialog.getByRole('alert')).toHaveText(
    'O Google não respondeu. Tente de novo em instantes.',
  );
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(calendar.getByText('Reunião de equipe')).toBeVisible();

  await request.post(`${E2E_GOOGLE_URL}/__control`, { data: { mode: 'ok' } });
  let confirmMessage = '';
  page.once('dialog', (d) => {
    confirmMessage = d.message();
    void d.accept();
  });
  await calendar.getByText('Reunião de equipe').click();
  await dialog.getByRole('button', { name: 'Excluir' }).click();
  await expect(dialog).toBeHidden();
  expect(confirmMessage).toBe('Excluir "Reunião de equipe"?');
  await expect(calendar.getByText('Reunião de equipe')).toBeHidden();

  await page.reload();
  await page.getByRole('button', { name: 'Calendário' }).click();
  await expect(calendar.getByText('Feriado')).toBeVisible();
  await expect(calendar.getByText('Reunião de equipe')).toBeHidden();
});

test('aba Agenda no painel direito mostra o dia, navega entre dias e respeita agendas ocultas', async ({
  page,
  request,
}) => {
  await openConnectedCalendar(page);
  await page.getByRole('button', { name: 'Notas' }).click();
  await page.getByRole('tab', { name: 'Agenda' }).click();
  const agenda = page.getByTestId('day-agenda');
  await expect(agenda.getByText('Reunião de equipe')).toBeVisible();
  await expect(agenda.getByText('Feriado')).toBeVisible();
  await expect(agenda.getByText('Academia')).toBeVisible();

  await page.getByRole('button', { name: 'Próximo dia' }).click();
  await expect(agenda.getByText('Reunião de equipe')).toBeHidden();
  await page.getByRole('button', { name: 'Hoje', exact: true }).click();
  await expect(agenda.getByText('Reunião de equipe')).toBeVisible();

  await page.getByLabel('Escolher dia').fill(isoDay(7));
  await expect(agenda.getByText('Academia')).toBeVisible();
  await expect(agenda.getByText('Reunião de equipe')).toBeHidden();

  // A aba escolhida continua após recarregar.
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Agenda' })).toHaveAttribute('aria-selected', 'true');
  await expect(agenda.getByText('Reunião de equipe')).toBeVisible();

  // Agenda oculta no Calendário some também do painel.
  await page.getByRole('button', { name: 'Calendário' }).click();
  await page.getByRole('checkbox', { name: 'Trabalho' }).uncheck();
  await page.getByRole('button', { name: 'Notas' }).click();
  await expect(agenda.getByText('Feriado')).toBeVisible();
  await expect(agenda.getByText('Reunião de equipe')).toBeHidden();
  await page.getByRole('button', { name: 'Calendário' }).click();
  await page.getByRole('checkbox', { name: 'Trabalho' }).check();

  // Google fora do ar: o dia já carregado aparece como desatualizado.
  await request.post(`${E2E_GOOGLE_URL}/__control`, { data: { mode: 'down' } });
  await page.getByRole('button', { name: 'Notas' }).click();
  await expect(page.getByRole('status')).toContainText('Desatualizado');
  await expect(agenda.getByText('Reunião de equipe')).toBeVisible();

  await page.getByRole('tab', { name: 'Backlinks' }).click();
  await expect(page.getByText(/Backlinks \(\d+\)/)).toBeVisible();
});

test('aba Agenda sem conta conectada leva ao Calendário', async ({ page }) => {
  await openConnectedCalendar(page);
  await page.getByRole('button', { name: 'Desconectar' }).click();
  await page.getByRole('button', { name: 'Notas' }).click();
  await page.getByRole('tab', { name: 'Agenda' }).click();
  await expect(page.getByText('Conecte o Google Agenda para ver os eventos do dia.')).toBeVisible();
  await page.getByRole('button', { name: 'Abrir Calendário' }).click();
  await expect(page.getByRole('button', { name: 'Conectar Google Agenda' })).toBeVisible();
});

test('cria, edita e move eventos pela aba Agenda; mudanças aparecem no Calendário', async ({
  page,
  request,
}) => {
  await openConnectedCalendar(page);
  await page.getByRole('button', { name: 'Notas' }).click();
  await page.getByRole('tab', { name: 'Agenda' }).click();
  const agenda = page.getByTestId('day-agenda');
  const today = isoDay(0);
  const lane = async (time: string) => {
    const box = await agenda.locator(`.fc-timegrid-slot-lane[data-time="${time}"]`).boundingBox();
    if (!box) throw new Error(`slot ${time} ausente`);
    return box;
  };
  const drag = async (x: number, fromY: number, toY: number) => {
    await page.mouse.move(x, fromY);
    await page.mouse.down();
    await page.mouse.move(x, toY, { steps: 10 });
    await page.mouse.up();
  };
  const event = (title: string) =>
    agenda.locator('.fc-timegrid-event:not(.fc-event-mirror)', { hasText: title });
  const expectStart = async (title: string, start: string) => {
    await event(title).click();
    const dialog = page.getByRole('dialog', { name: 'Editar evento' });
    await expect(dialog.getByLabel('Início')).toHaveValue(`${today}T${start}`);
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
  };

  // Criar arrastando 14:00 → 15:30.
  const from = await lane('14:00:00');
  const to = await lane('15:00:00');
  await drag(from.x + from.width / 2, from.y + 2, to.y + to.height - 2);
  const created = page.getByRole('dialog', { name: 'Novo evento' });
  await expect(created.getByLabel('Início')).toHaveValue(`${today}T14:00`);
  await expect(created.getByLabel('Fim')).toHaveValue(`${today}T15:30`);
  await created.getByLabel('Título').fill('Foco');
  await created.getByRole('button', { name: 'Salvar' }).click();
  await expect(event('Foco')).toBeVisible();

  // Mover 14:00 → 16:00.
  const foco = await event('Foco').boundingBox();
  if (!foco) throw new Error('evento ausente');
  await drag(foco.x + foco.width / 2, foco.y + 4, (await lane('16:00:00')).y + 4);
  await expectStart('Foco', '16:00');

  // Editar pelo modal.
  await event('Reunião de equipe').click();
  const dialog = page.getByRole('dialog', { name: 'Editar evento' });
  await dialog.getByLabel('Título').fill('Reunião (painel)');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(event('Reunião (painel)')).toBeVisible();

  // Google recusa: o evento volta para 10:00 e aparece o aviso.
  await request.post(`${E2E_GOOGLE_URL}/__control`, { data: { mode: 'down' } });
  const meeting = await event('Reunião (painel)').boundingBox();
  if (!meeting) throw new Error('evento ausente');
  await drag(meeting.x + meeting.width / 2, meeting.y + 4, (await lane('12:00:00')).y + 4);
  await expect(page.getByRole('alert')).toHaveText(
    'O Google não respondeu. Tente de novo em instantes.',
  );
  await expectStart('Reunião (painel)', '10:00');
  await request.post(`${E2E_GOOGLE_URL}/__control`, { data: { mode: 'ok' } });

  // Excluir pelo modal do painel.
  page.once('dialog', (d) => void d.accept());
  await event('Foco').click();
  await page
    .getByRole('dialog', { name: 'Editar evento' })
    .getByRole('button', { name: 'Excluir' })
    .click();
  await expect(event('Foco')).toBeHidden();

  await page.getByRole('button', { name: 'Calendário' }).click();
  const calendar = page.getByTestId('calendar');
  await expect(calendar.getByText('Reunião (painel)')).toBeVisible();
  await expect(calendar.getByText('Foco')).toBeHidden();
});
