import { useEffect, useState } from 'react';
import { AppShell } from './AppShell.tsx';
import { me } from './api.ts';
import { Login } from './Login.tsx';

type Status = 'loading' | 'anonymous' | 'authenticated';

export function App() {
  const [status, setStatus] = useState<Status>('loading');

  useEffect(() => {
    me()
      .then(() => setStatus('authenticated'))
      .catch(() => setStatus('anonymous'));
  }, []);

  if (status === 'loading') return null;
  if (status === 'anonymous') return <Login onSuccess={() => setStatus('authenticated')} />;
  return <AppShell onLogout={() => setStatus('anonymous')} />;
}
