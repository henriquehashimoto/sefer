import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import type { Calendar, CalendarEvent } from '../api.ts';
import { draftFromEvent, draftFromSelection } from './draft.ts';
import { EventModal } from './EventModal.tsx';

afterEach(cleanup);

const calendars: Calendar[] = [
  { id: 'eu@example.com', name: 'Pessoal', color: '#4285f4', primary: true },
  { id: 'trabalho', name: 'Trabalho', color: '#0b8043', primary: false },
];

function setup(
  draft = draftFromSelection(
    new Date(2026, 10, 30, 14),
    new Date(2026, 10, 30, 15),
    false,
    'eu@example.com',
  ),
) {
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<EventModal draft={draft} calendars={calendars} onSave={onSave} onClose={() => {}} />);
  return { onSave, user: userEvent.setup() };
}

test('exige título antes de salvar', async () => {
  const { onSave, user } = setup();
  await user.click(screen.getByRole('button', { name: 'Salvar' }));
  expect(screen.getByRole('alert').textContent).toBe('Informe um título.');
  expect(onSave).not.toHaveBeenCalled();
});

test('exige que o fim seja depois do início', async () => {
  const { onSave, user } = setup();
  await user.type(screen.getByLabelText('Título'), 'Planejamento');
  const end = screen.getByLabelText('Fim');
  await user.clear(end);
  await user.type(end, '2026-11-30T13:00');
  await user.click(screen.getByRole('button', { name: 'Salvar' }));
  expect(screen.getByRole('alert').textContent).toBe('O fim precisa ser depois do início.');
  expect(onSave).not.toHaveBeenCalled();
});

test('salva evento com horário convertido para ISO com fuso', async () => {
  const { onSave, user } = setup();
  await user.type(screen.getByLabelText('Título'), 'Planejamento');
  await user.selectOptions(screen.getByLabelText('Agenda'), 'trabalho');
  await user.click(screen.getByRole('button', { name: 'Salvar' }));
  expect(onSave).toHaveBeenCalledTimes(1);
  const input = onSave.mock.calls[0]?.[0];
  expect(input).toMatchObject({ calendarId: 'trabalho', title: 'Planejamento', allDay: false });
  expect(Date.parse(input.start)).toBe(new Date(2026, 10, 30, 14).getTime());
  expect(Date.parse(input.end)).toBe(new Date(2026, 10, 30, 15).getTime());
  expect(input.start).toMatch(/^2026-11-30T14:00:00[+-]\d{2}:\d{2}$/);
});

test('dia inteiro mostra o fim inclusivo e envia o fim exclusivo', async () => {
  const draft = draftFromSelection(
    new Date(2026, 11, 1),
    new Date(2026, 11, 3),
    true,
    'eu@example.com',
  );
  const { onSave, user } = setup(draft);
  expect((screen.getByLabelText('Fim') as HTMLInputElement).value).toBe('2026-12-02');
  await user.type(screen.getByLabelText('Título'), 'Viagem');
  await user.click(screen.getByRole('button', { name: 'Salvar' }));
  expect(onSave.mock.calls[0]?.[0]).toMatchObject({
    allDay: true,
    start: '2026-12-01',
    end: '2026-12-03',
  });
});

const EXISTING_EVENT: CalendarEvent = {
  id: 'reuniao',
  calendarId: 'trabalho',
  title: 'Reunião de equipe',
  description: 'Pauta semanal',
  allDay: false,
  start: '2026-11-30T10:00:00-03:00',
  end: '2026-11-30T11:00:00-03:00',
  recurring: false,
  notePath: null,
};

test('botão de nota aparece apenas para evento existente e alterna entre Criar nota e Abrir nota', async () => {
  const user = userEvent.setup();
  const onOpenNote = vi.fn().mockResolvedValue(undefined);

  // Novo evento: não exibe botão de nota
  const newDraft = draftFromSelection(
    new Date(2026, 10, 30, 14),
    new Date(2026, 10, 30, 15),
    false,
    'eu@example.com',
  );
  const { rerender } = render(
    <EventModal
      draft={newDraft}
      calendars={calendars}
      onSave={vi.fn().mockResolvedValue(undefined)}
      onOpenNote={onOpenNote}
      onClose={() => {}}
    />,
  );
  expect(screen.queryByRole('button', { name: 'Criar nota' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Abrir nota' })).toBeNull();

  // Evento existente sem notePath: exibe "Criar nota"
  rerender(
    <EventModal
      draft={draftFromEvent(EXISTING_EVENT)}
      calendars={calendars}
      onSave={vi.fn().mockResolvedValue(undefined)}
      onOpenNote={onOpenNote}
      onClose={() => {}}
    />,
  );
  await user.click(screen.getByRole('button', { name: 'Criar nota' }));
  expect(onOpenNote).toHaveBeenCalledTimes(1);

  // Evento existente com notePath: exibe "Abrir nota"
  rerender(
    <EventModal
      draft={draftFromEvent({
        ...EXISTING_EVENT,
        notePath: 'Eventos/2026-11-30 - Reunião de equipe.md',
      })}
      calendars={calendars}
      onSave={vi.fn().mockResolvedValue(undefined)}
      onOpenNote={onOpenNote}
      onClose={() => {}}
    />,
  );
  await user.click(screen.getByRole('button', { name: 'Abrir nota' }));
  expect(onOpenNote).toHaveBeenCalledTimes(2);
});

test('exibe alerta quando abrir ou criar nota do evento falha', async () => {
  const user = userEvent.setup();
  const onOpenNote = vi.fn().mockRejectedValue(new Error('Falha ao criar nota.'));

  render(
    <EventModal
      draft={draftFromEvent(EXISTING_EVENT)}
      calendars={calendars}
      onSave={vi.fn().mockResolvedValue(undefined)}
      onOpenNote={onOpenNote}
      onClose={() => {}}
    />,
  );

  await user.click(screen.getByRole('button', { name: 'Criar nota' }));
  expect(screen.getByRole('alert').textContent).toBe('Falha ao criar nota.');
});
