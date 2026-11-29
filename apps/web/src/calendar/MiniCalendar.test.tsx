import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { MiniCalendar } from './MiniCalendar.tsx';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

test('renderiza o mês atual, marca hoje, notas existentes e dia ativo, e dispara onSelectDate', async () => {
  const user = userEvent.setup();
  const onSelectDate = vi.fn();

  render(
    <MiniCalendar
      today="2026-11-28"
      activeDate="2026-11-15"
      existingDates={new Set(['2026-11-15', '2026-11-28'])}
      onSelectDate={onSelectDate}
    />,
  );

  expect(screen.getByText(/novembro de 2026/i)).toBeTruthy();

  const todayBtn = screen.getByRole('button', { name: 'Nota diária 2026-11-28' });
  expect(todayBtn.getAttribute('data-today')).toBe('true');
  expect(todayBtn.getAttribute('data-has-note')).toBe('true');

  const activeBtn = screen.getByRole('button', { name: 'Nota diária 2026-11-15' });
  expect(activeBtn.getAttribute('aria-current')).toBe('date');
  expect(activeBtn.getAttribute('data-has-note')).toBe('true');

  const emptyDayBtn = screen.getByRole('button', { name: 'Nota diária 2026-11-20' });
  expect(emptyDayBtn.getAttribute('data-has-note')).toBeNull();
  await user.click(emptyDayBtn);
  expect(onSelectDate).toHaveBeenCalledWith('2026-11-20');
});

test('navega para mês anterior e próximo mês e persiste estado recolhido no localStorage', async () => {
  const user = userEvent.setup();

  render(<MiniCalendar today="2026-11-28" existingDates={new Set()} onSelectDate={vi.fn()} />);

  await user.click(screen.getByRole('button', { name: 'Mês anterior' }));
  expect(screen.getByText(/outubro de 2026/i)).toBeTruthy();

  await user.click(screen.getByRole('button', { name: 'Próximo mês' }));
  await user.click(screen.getByRole('button', { name: 'Próximo mês' }));
  expect(screen.getByText(/dezembro de 2026/i)).toBeTruthy();

  // Recolher e confirmar persistência
  const toggle = screen.getByRole('button', { name: 'Diário' });
  await user.click(toggle);
  expect(screen.queryByRole('button', { name: 'Mês anterior' })).toBeNull();
  expect(window.localStorage.getItem('sefer.miniCalendar.open')).toBe('false');

  // Reabrir
  await user.click(toggle);
  expect(screen.getByRole('button', { name: 'Mês anterior' })).toBeTruthy();
  expect(window.localStorage.getItem('sefer.miniCalendar.open')).toBe('true');
});
