import { CalendarDays, FileText, LogOut, Search, Waypoints } from 'lucide-react';
import { logout } from './api.ts';

const VIEWS = [
  { id: 'notes', label: 'Notas', icon: FileText },
  { id: 'search', label: 'Busca', icon: Search },
  { id: 'graph', label: 'Grafo', icon: Waypoints },
  { id: 'calendar', label: 'Calendário', icon: CalendarDays },
] as const;

const iconButton = 'rounded-md p-2 text-muted hover:bg-bg hover:text-fg';

export function AppShell({ onLogout }: { onLogout: () => void }) {
  async function handleLogout() {
    await logout().catch(() => {});
    onLogout();
  }

  return (
    <div className="flex h-screen bg-bg text-fg">
      <nav
        aria-label="Navegação principal"
        className="flex w-12 flex-col items-center gap-1 border-r border-line bg-bg-alt py-3"
      >
        {VIEWS.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" title={label} aria-label={label} className={iconButton}>
            <Icon size={18} />
          </button>
        ))}
        <button
          type="button"
          title="Sair"
          aria-label="Sair"
          onClick={handleLogout}
          className={`mt-auto ${iconButton}`}
        >
          <LogOut size={18} />
        </button>
      </nav>
      <aside className="hidden w-64 border-r border-line bg-bg-alt p-4 text-sm text-muted md:block">
        Arquivos
      </aside>
      <main className="flex-1 overflow-auto">
        <article className="mx-auto max-w-[44rem] px-8 py-16 font-reading">
          <h1 className="text-4xl">Bem-vindo ao Sefer</h1>
          <p className="mt-4 text-muted">As notas chegam na próxima fase.</p>
        </article>
      </main>
    </div>
  );
}
