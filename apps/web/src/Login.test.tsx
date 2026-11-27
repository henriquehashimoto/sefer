import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { Login } from './Login.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    }),
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

async function submit() {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Senha'), 'senha-muito-forte');
  await user.type(screen.getByLabelText('Código 2FA'), '123456');
  await user.click(screen.getByRole('button', { name: 'Entrar' }));
}

test('envia as credenciais e chama onSuccess', async () => {
  const fetch = mockFetch(200, { ok: true });
  const onSuccess = vi.fn();
  render(<Login onSuccess={onSuccess} />);
  await submit();
  expect(onSuccess).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledWith(
    '/api/auth/login',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ password: 'senha-muito-forte', code: '123456' }),
    }),
  );
});

test('mostra mensagem em credenciais inválidas', async () => {
  mockFetch(401, { error: 'invalid_credentials' });
  const onSuccess = vi.fn();
  render(<Login onSuccess={onSuccess} />);
  await submit();
  expect((await screen.findByRole('alert')).textContent).toBe('Senha ou código inválidos.');
  expect(onSuccess).not.toHaveBeenCalled();
});

test('mostra mensagem de bloqueio', async () => {
  mockFetch(429, { error: 'too_many_attempts' });
  render(<Login onSuccess={vi.fn()} />);
  await submit();
  expect((await screen.findByRole('alert')).textContent).toBe(
    'Muitas tentativas. Aguarde 15 minutos.',
  );
});
