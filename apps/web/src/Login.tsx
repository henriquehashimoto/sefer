import { type FormEvent, useState } from 'react';
import { ApiError, login } from './api.ts';

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'Senha ou código inválidos.',
  too_many_attempts: 'Muitas tentativas. Aguarde 15 minutos.',
  not_configured: 'Nenhum usuário configurado. Rode "pnpm sefer setup" no servidor.',
};

const inputClass =
  'mt-1 w-full rounded-md border border-line bg-bg px-3 py-2 outline-none focus:border-accent';

export function Login({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(password, code);
      onSuccess();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? (MESSAGES[err.code] ?? 'Erro inesperado.')
          : 'Sem conexão com o servidor.',
      );
      setCode('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-bg text-fg">
      <form
        onSubmit={handleSubmit}
        className="w-80 space-y-4 rounded-xl border border-line bg-bg-alt p-8"
      >
        <h1 className="font-reading text-3xl">Sefer</h1>
        <label className="block text-sm">
          Senha
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          Código 2FA
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className={inputClass}
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-md bg-accent py-2 font-medium text-bg disabled:opacity-50"
        >
          Entrar
        </button>
      </form>
    </main>
  );
}
