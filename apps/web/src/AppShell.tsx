import { parseFrontmatter } from '@sefer/markdown';
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Code2,
  Command,
  Eye,
  FileText,
  LogOut,
  PanelLeft,
  PanelRight,
  Search,
  Settings,
  Waypoints,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ApiError,
  type Backlink,
  type ColorScheme,
  type CssAsset,
  createFolder,
  deleteCanvas,
  deleteNote,
  deleteSnippet,
  deleteTheme,
  type EventNoteResponse,
  fetchBacklinks,
  fetchDailyTemplate,
  fetchNote,
  fetchNotes,
  fetchSettings,
  fetchSnippetCss,
  fetchSnippets,
  fetchTags,
  fetchThemeCss,
  fetchThemes,
  fetchTree,
  logout,
  type NoteSummary,
  openDailyNote,
  renameCanvas,
  renameNote,
  saveCanvas,
  saveDailyTemplate,
  saveNote,
  saveSnippet,
  saveTheme,
  type TagCount,
  type TreeNode,
  updateSettings,
  type VaultSettings,
} from './api.ts';
import { CalendarView } from './calendar/CalendarView.tsx';
import { localTodayIso } from './calendar/MiniCalendar.tsx';
import { CanvasView } from './canvas/CanvasView.tsx';
import { ConflictModal, type ConflictState } from './components/ConflictModal.tsx';
import { ContextPanel } from './components/ContextPanel.tsx';
import { FileTree } from './components/FileTree.tsx';
import { QuickSwitcher } from './components/QuickSwitcher.tsx';
import { SearchPanel } from './components/SearchPanel.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import { MarkdownEditor } from './editor/MarkdownEditor.tsx';
import type { ColorGroup } from './graph/filter.ts';
import {
  clearLegacyGraphGroups,
  GlobalGraphView,
  resolveInitialGraphGroups,
} from './graph/GlobalGraphView.tsx';
import {
  applyColorScheme,
  applySnippetStyles,
  applyThemeCss,
  watchSystemColorScheme,
} from './theme/manager.ts';

type LeftTab = 'files' | 'search';
type MainView = 'notes' | 'graph' | 'calendar' | 'canvas';
type SaveStatus = 'saved' | 'dirty' | 'saving' | 'conflict' | 'error';

const STATUS_LABEL: Record<SaveStatus, string> = {
  saved: 'Salvo',
  dirty: 'Não salvo',
  saving: 'Salvando…',
  conflict: 'Conflito',
  error: 'Erro ao salvar',
};

function ensureMd(raw: string): string {
  const cleaned = raw.trim().replace(/^\/+/, '');
  return cleaned.toLowerCase().endsWith('.md') ? cleaned : `${cleaned}.md`;
}

const isCanvasPath = (p: string) => p.toLowerCase().endsWith('.canvas');

function firstFileInTree(nodes: TreeNode[]): string | null {
  for (const n of nodes) {
    if (n.type === 'file' && !isCanvasPath(n.path)) return n.path;
  }
  for (const n of nodes) {
    if (n.type === 'folder') {
      const found = firstFileInTree(n.children);
      if (found) return found;
    }
  }
  return null;
}

function resolveTargetToPath(target: string, notes: NoteSummary[]): string | null {
  const clean = target.replace(/\.md$/i, '').toLowerCase();
  const byFull = notes.find((n) => n.path.replace(/\.md$/i, '').toLowerCase() === clean);
  if (byFull) return byFull.path;
  const byBase = notes.find((n) => {
    const base = (n.path.split('/').pop() ?? n.path).replace(/\.md$/i, '').toLowerCase();
    return base === clean;
  });
  if (byBase) return byBase.path;
  const byAlias = notes.find((n) => n.aliases.some((a) => a.toLowerCase() === clean));
  return byAlias?.path ?? null;
}

const iconButton = 'rounded-md p-2 text-muted hover:bg-hover hover:text-fg';
// Referência estável: um [] novo a cada render recalcularia os eventos do calendário.
const NO_HIDDEN_CALENDARS: string[] = [];
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAILY_LINK_RE = /^Daily\/(\d{4}-\d{2}-\d{2})$/i;

type LinkedEventInfo = { eventId: string; date: string | null };

function extractLinkedEvent(content: string): LinkedEventInfo | null {
  const { data } = parseFrontmatter(content);
  const rawEvent = typeof data.event === 'string' ? data.event.trim() : '';
  if (!rawEvent) return null;
  const rawDate = typeof data.date === 'string' ? data.date.trim() : '';
  return {
    eventId: rawEvent,
    date: ISO_DATE_RE.test(rawDate) ? rawDate : null,
  };
}

// Retorno do OAuth do Google: o servidor redireciona para /?view=calendar[&google_error=...].
function readOAuthReturn() {
  const q = new URLSearchParams(window.location.search);
  return q.get('view') === 'calendar' ? { error: q.get('google_error') } : null;
}

export function AppShell({ onLogout }: { onLogout: () => void }) {
  const [oauthReturn] = useState(readOAuthReturn);
  const [mainView, setMainView] = useState<MainView>(oauthReturn ? 'calendar' : 'notes');
  useEffect(() => {
    if (oauthReturn) window.history.replaceState(null, '', window.location.pathname);
  }, [oauthReturn]);
  const [leftTab, setLeftTab] = useState<LeftTab>('files');
  const [leftOpen, setLeftOpen] = useState(
    () => typeof window === 'undefined' || window.innerWidth >= 768,
  );
  const [rightOpen, setRightOpen] = useState(true);
  const [livePreview, setLivePreview] = useState(true);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<VaultSettings>({
    colorScheme: 'system',
    theme: null,
    enabledSnippets: [],
  });
  const [themes, setThemes] = useState<CssAsset[]>([]);
  const [snippets, setSnippets] = useState<CssAsset[]>([]);
  const [snippetRevision, setSnippetRevision] = useState(0);

  const [tree, setTree] = useState<TreeNode[]>([]);
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [tags, setTags] = useState<TagCount[]>([]);

  const [activePath, setActivePath] = useState<string | null>(null);
  const [canvasPath, setCanvasPath] = useState<string | null>(null);
  // Muda quando o arquivo do canvas aberto é reescrito pelo servidor, para recarregá-lo.
  const [canvasRevision, setCanvasRevision] = useState(0);
  const [linkedEvent, setLinkedEvent] = useState<LinkedEventInfo | null>(null);
  const [requestedAgenda, setRequestedAgenda] = useState<{
    date: string | null;
    seq: number;
  } | null>(null);
  const [editorVersion, setEditorVersion] = useState(0);
  const [graphRevision, setGraphRevision] = useState(0);
  const [initialContent, setInitialContent] = useState('');
  const [backlinks, setBacklinks] = useState<Backlink[]>([]);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);

  const currentContentRef = useRef('');
  const baseHashRef = useRef<string | null>(null);
  const activePathRef = useRef<string | null>(null);
  activePathRef.current = activePath;
  const dirtyRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initializedRef = useRef(false);
  const graphGroupsSaveSeqRef = useRef(0);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3500);
  }, []);

  useEffect(() => {
    Promise.all([fetchSettings(), fetchThemes(), fetchSnippets()])
      .then(([settingsRes, themesRes, snippetsRes]) => {
        const resolved = resolveInitialGraphGroups(settingsRes.settings.graphGroups);
        setSettings({
          ...settingsRes.settings,
          graphGroups: resolved.groups,
        });
        setThemes(themesRes.themes);
        setSnippets(snippetsRes.snippets);
        if (resolved.shouldPersist) {
          void updateSettings({ graphGroups: resolved.groups })
            .then(() => clearLegacyGraphGroups())
            .catch(() => {});
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    applyColorScheme(settings.colorScheme);
    if (settings.colorScheme !== 'system') return;
    return watchSystemColorScheme((prefersDark) => {
      applyColorScheme('system', prefersDark);
    });
  }, [settings.colorScheme]);

  useEffect(() => {
    let cancelled = false;
    if (!settings.theme) {
      applyThemeCss(null);
      return;
    }
    fetchThemeCss(settings.theme)
      .then((css) => {
        if (!cancelled) applyThemeCss(css);
      })
      .catch(() => {
        if (!cancelled) applyThemeCss(null);
      });
    return () => {
      cancelled = true;
    };
  }, [settings.theme]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: snippetRevision força recarga após editar um snippet ativo
  useEffect(() => {
    let cancelled = false;
    if (settings.enabledSnippets.length === 0) {
      applySnippetStyles([]);
      return;
    }
    Promise.all(
      settings.enabledSnippets.map(async (name) => {
        try {
          const css = await fetchSnippetCss(name);
          return { name, css };
        } catch {
          return null;
        }
      }),
    ).then((loaded) => {
      if (cancelled) return;
      applySnippetStyles(
        loaded.filter((item): item is { name: string; css: string } => item !== null),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [settings.enabledSnippets, snippetRevision]);

  const handleChangeColorScheme = useCallback(
    async (colorScheme: ColorScheme) => {
      setSettings((prev) => ({ ...prev, colorScheme }));
      try {
        const res = await updateSettings({ colorScheme });
        setSettings(res.settings);
      } catch {
        showToast('Não foi possível salvar a aparência.');
      }
    },
    [showToast],
  );

  const handleSelectTheme = useCallback(
    async (theme: string | null) => {
      setSettings((prev) => ({ ...prev, theme }));
      try {
        const res = await updateSettings({ theme });
        setSettings(res.settings);
      } catch {
        showToast('Não foi possível alterar o tema.');
      }
    },
    [showToast],
  );

  const handleUploadTheme = useCallback(
    async (name: string, css: string) => {
      try {
        const saved = await saveTheme(name, css);
        const list = await fetchThemes();
        setThemes(list.themes);
        const res = await updateSettings({ theme: saved.theme.name });
        setSettings(res.settings);
        applyThemeCss(css);
        showToast(`Tema "${saved.theme.name}" importado.`);
      } catch (err) {
        if (err instanceof ApiError && err.status === 413) {
          showToast('Arquivo de tema excede o limite de 512 KB.');
        } else {
          showToast('Não foi possível importar o tema.');
        }
      }
    },
    [showToast],
  );

  const handleDeleteTheme = useCallback(
    async (name: string) => {
      try {
        await deleteTheme(name);
        const [list, settingsRes] = await Promise.all([fetchThemes(), fetchSettings()]);
        setThemes(list.themes);
        setSettings(settingsRes.settings);
        showToast(`Tema "${name}" excluído.`);
      } catch {
        showToast('Não foi possível excluir o tema.');
      }
    },
    [showToast],
  );

  const handleToggleSnippet = useCallback(
    async (name: string, enabled: boolean) => {
      const next = enabled
        ? Array.from(new Set([...settings.enabledSnippets, name]))
        : settings.enabledSnippets.filter((s) => s !== name);
      setSettings((prev) => ({ ...prev, enabledSnippets: next }));
      try {
        const res = await updateSettings({ enabledSnippets: next });
        setSettings(res.settings);
      } catch {
        showToast('Não foi possível atualizar os snippets.');
      }
    },
    [settings.enabledSnippets, showToast],
  );

  const handleSaveSnippet = useCallback(
    async (name: string, css: string, isNew: boolean) => {
      try {
        const saved = await saveSnippet(name, css);
        const list = await fetchSnippets();
        setSnippets(list.snippets);
        if (isNew && !settings.enabledSnippets.includes(saved.snippet.name)) {
          const res = await updateSettings({
            enabledSnippets: [...settings.enabledSnippets, saved.snippet.name],
          });
          setSettings(res.settings);
        } else if (settings.enabledSnippets.includes(saved.snippet.name)) {
          setSnippetRevision((r) => r + 1);
        }
        showToast(`Snippet "${saved.snippet.name}" salvo.`);
      } catch (err) {
        if (err instanceof ApiError && err.status === 413) {
          showToast('Snippet excede o limite de 512 KB.');
        } else {
          showToast('Não foi possível salvar o snippet.');
        }
        throw err;
      }
    },
    [settings.enabledSnippets, showToast],
  );

  const handleLoadSnippetCss = useCallback(
    async (name: string) => {
      try {
        return await fetchSnippetCss(name);
      } catch {
        showToast('Não foi possível carregar o snippet.');
        throw new Error('snippet_load_failed');
      }
    },
    [showToast],
  );

  const handleDeleteSnippet = useCallback(
    async (name: string) => {
      try {
        await deleteSnippet(name);
        const [list, settingsRes] = await Promise.all([fetchSnippets(), fetchSettings()]);
        setSnippets(list.snippets);
        setSettings(settingsRes.settings);
        showToast(`Snippet "${name}" excluído.`);
      } catch {
        showToast('Não foi possível excluir o snippet.');
      }
    },
    [showToast],
  );

  const handleLoadDailyTemplate = useCallback(async () => {
    try {
      const res = await fetchDailyTemplate();
      return res.content;
    } catch {
      showToast('Não foi possível carregar o template da nota diária.');
      throw new Error('daily_template_load_failed');
    }
  }, [showToast]);

  const handleSaveDailyTemplate = useCallback(
    async (content: string) => {
      try {
        await saveDailyTemplate(content);
        showToast('Template da nota diária salvo.');
      } catch (err) {
        if (err instanceof ApiError && err.status === 413) {
          showToast('Template excede o limite de tamanho.');
        } else {
          showToast('Não foi possível salvar o template da nota diária.');
        }
        throw err;
      }
    },
    [showToast],
  );

  const hiddenCalendarsSaveSeqRef = useRef(0);
  const handleChangeHiddenCalendars = useCallback(
    (hiddenCalendars: string[]) => {
      setSettings((prev) => ({ ...prev, hiddenCalendars }));
      const seq = ++hiddenCalendarsSaveSeqRef.current;
      void updateSettings({ hiddenCalendars })
        .then((res) => {
          if (hiddenCalendarsSaveSeqRef.current === seq) setSettings(res.settings);
        })
        .catch(() => showToast('Não foi possível salvar as agendas visíveis.'));
    },
    [showToast],
  );

  const handleChangeGraphGroups = useCallback(
    (graphGroups: ColorGroup[]) => {
      setSettings((prev) => ({ ...prev, graphGroups }));
      const seq = ++graphGroupsSaveSeqRef.current;
      void updateSettings({ graphGroups })
        .then((res) => {
          if (graphGroupsSaveSeqRef.current === seq) {
            setSettings(res.settings);
          }
        })
        .catch(() => {
          showToast('Não foi possível salvar os grupos de cor do grafo.');
        });
    },
    [showToast],
  );

  const refreshMetadata = useCallback(async (pathForBacklinks?: string | null) => {
    const [treeRes, notesRes, tagsRes] = await Promise.all([
      fetchTree(),
      fetchNotes(),
      fetchTags(),
    ]);
    setTree(treeRes.tree);
    setNotes(notesRes.notes);
    setTags(tagsRes.tags);
    setGraphRevision((r) => r + 1);
    const blPath = pathForBacklinks ?? activePathRef.current;
    if (blPath) {
      fetchBacklinks(blPath)
        .then((r) => setBacklinks(r.backlinks))
        .catch(() => setBacklinks([]));
    } else {
      setBacklinks([]);
    }
    return treeRes.tree;
  }, []);

  const persistCurrent = useCallback(async () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const targetPath = activePathRef.current;
    if (!targetPath || !dirtyRef.current) return;

    const contentToSave = currentContentRef.current;
    setSaveStatus('saving');
    try {
      const saved = await saveNote(targetPath, contentToSave, baseHashRef.current);
      if (activePathRef.current === targetPath) {
        baseHashRef.current = saved.hash;
        if (currentContentRef.current === contentToSave) {
          dirtyRef.current = false;
          setSaveStatus('saved');
        }
      }
      await refreshMetadata(targetPath);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setSaveStatus('conflict');
        setConflict({
          path: targetPath,
          localContent: contentToSave,
          diskContent: String(err.body.currentContent ?? ''),
          diskHash: String(err.body.currentHash ?? ''),
        });
      } else {
        setSaveStatus('error');
        showToast('Erro ao salvar a nota.');
      }
    }
  }, [refreshMetadata, showToast]);

  const openNote = useCallback(
    async (notePath: string, pushHistory = true, showNotes = true) => {
      if (dirtyRef.current) {
        await persistCurrent();
      }
      if (showNotes) setMainView('notes');
      try {
        const file = await fetchNote(notePath);
        setActivePath(file.path);
        activePathRef.current = file.path;
        currentContentRef.current = file.content;
        baseHashRef.current = file.hash;
        dirtyRef.current = false;
        setLinkedEvent(extractLinkedEvent(file.content));
        setInitialContent(file.content);
        setEditorVersion((v) => v + 1);
        setSaveStatus('saved');
        if (pushHistory) {
          setHistory((prev) => {
            const sliced = prev.slice(0, historyIdx + 1);
            if (sliced[sliced.length - 1] === file.path) return sliced;
            const next = [...sliced, file.path];
            setHistoryIdx(next.length - 1);
            return next;
          });
        }
        const bl = await fetchBacklinks(file.path);
        setBacklinks(bl.backlinks);
      } catch {
        showToast(`Não foi possível abrir ${notePath}.`);
      }
    },
    [historyIdx, persistCurrent, showToast],
  );

  // Carga inicial
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    void refreshMetadata(null).then((loadedTree) => {
      const hasWelcome = loadedTree.some((n) => n.type === 'file' && n.path === 'Bem-vindo.md');
      const initial = hasWelcome ? 'Bem-vindo.md' : firstFileInTree(loadedTree);
      if (initial) void openNote(initial, true, !oauthReturn);
    });
  }, [openNote, refreshMetadata, oauthReturn]);

  // Atalhos globais: Cmd/Ctrl+O ou Cmd/Ctrl+K (Quick Switcher), Cmd/Ctrl+Shift+F (Busca)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        (e.key.toLowerCase() === 'o' || e.key.toLowerCase() === 'k')
      ) {
        e.preventDefault();
        setSwitcherOpen((v) => !v);
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setLeftTab('search');
        setLeftOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleEditorChange = useCallback(
    (nextContent: string) => {
      currentContentRef.current = nextContent;
      dirtyRef.current = true;
      setSaveStatus('dirty');
      const nextLinked = extractLinkedEvent(nextContent);
      setLinkedEvent((prev) =>
        prev?.eventId === nextLinked?.eventId && prev?.date === nextLinked?.date
          ? prev
          : nextLinked,
      );
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        void persistCurrent();
      }, 800);
    },
    [persistCurrent],
  );

  const handleOpenDailyNote = useCallback(
    async (date: string) => {
      if (dirtyRef.current) {
        await persistCurrent();
      }
      try {
        const result = await openDailyNote(date);
        if (result.created) {
          await refreshMetadata(result.note.path);
        }
        await openNote(result.note.path);
        if (result.eventsUnavailable) {
          showToast('Nota diária criada sem os eventos do Google Agenda.');
        }
      } catch {
        showToast(`Não foi possível abrir a nota diária de ${date}.`);
      }
    },
    [openNote, persistCurrent, refreshMetadata, showToast],
  );

  const handleCreateNote = useCallback(
    async (rawName?: string) => {
      const input = rawName ?? window.prompt('Nome da nova nota (ex.: Ideias ou Projetos/Nova):');
      if (!input?.trim()) return;
      const cleaned = input.trim().replace(/^\/+/, '');
      const dailyMatch = DAILY_LINK_RE.exec(cleaned.replace(/\.md$/i, ''));
      if (dailyMatch?.[1]) {
        await handleOpenDailyNote(dailyMatch[1]);
        return;
      }
      const notePath = ensureMd(cleaned);
      const title = (notePath.split('/').pop() ?? notePath).replace(/\.md$/i, '');
      try {
        await saveNote(notePath, `# ${title}\n\n`, null);
        await refreshMetadata(notePath);
        await openNote(notePath);
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          await openNote(notePath);
        } else {
          showToast('Não foi possível criar a nota.');
        }
      }
    },
    [handleOpenDailyNote, openNote, refreshMetadata, showToast],
  );

  const openCanvas = useCallback(
    async (path: string) => {
      if (dirtyRef.current) await persistCurrent();
      setCanvasPath(path);
      setMainView('canvas');
    },
    [persistCurrent],
  );

  async function handleCreateCanvas() {
    const input = window.prompt('Nome do novo canvas (ex.: Fluxos/Onboarding):');
    if (!input?.trim()) return;
    const cleaned = input.trim().replace(/^\/+/, '');
    const canvasFile = isCanvasPath(cleaned) ? cleaned : `${cleaned}.canvas`;
    try {
      await saveCanvas(canvasFile, JSON.stringify({ nodes: [], edges: [] }), null);
      await refreshMetadata(activePathRef.current);
      await openCanvas(canvasFile);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) await openCanvas(canvasFile);
      else showToast('Não foi possível criar o canvas.');
    }
  }

  async function handleCreateFolder() {
    const input = window.prompt('Nome da nova pasta (ex.: Estudos/2026):');
    if (!input?.trim()) return;
    try {
      await createFolder(input.trim());
      await refreshMetadata();
    } catch {
      showToast('Nome de pasta inválido.');
    }
  }

  async function handleRenameCanvas(fromPath: string) {
    const input = window.prompt('Novo caminho/nome do canvas:', fromPath.replace(/\.canvas$/i, ''));
    if (!input?.trim()) return;
    const cleaned = input.trim().replace(/^\/+/, '');
    const toPath = isCanvasPath(cleaned) ? cleaned : `${cleaned}.canvas`;
    if (toPath === fromPath) return;
    try {
      const res = await renameCanvas(fromPath, toPath);
      await refreshMetadata(activePathRef.current);
      if (canvasPath === fromPath) setCanvasPath(res.path);
    } catch {
      showToast('Não foi possível renomear o canvas.');
    }
  }

  async function handleDeleteCanvas(targetPath: string) {
    if (!window.confirm(`Mover "${targetPath}" para a lixeira (.trash)?`)) return;
    try {
      await deleteCanvas(targetPath);
      await refreshMetadata(activePathRef.current);
      if (canvasPath === targetPath) {
        setCanvasPath(null);
        setMainView('notes');
      }
    } catch {
      showToast('Não foi possível excluir o canvas.');
    }
  }

  async function handleRenameNote(fromPath: string) {
    if (isCanvasPath(fromPath)) return handleRenameCanvas(fromPath);
    const suggested = fromPath.replace(/\.md$/i, '');
    const input = window.prompt('Novo caminho/nome da nota:', suggested);
    if (!input?.trim()) return;
    const toPath = ensureMd(input);
    if (toPath === fromPath) return;
    if (dirtyRef.current && activePathRef.current === fromPath) {
      await persistCurrent();
    }
    try {
      const res = await renameNote(fromPath, toPath);
      await refreshMetadata(res.path);
      if (activePathRef.current === fromPath) {
        await openNote(res.path, false);
      }
      if (canvasPath && res.updatedCanvases.includes(canvasPath)) setCanvasRevision((r) => r + 1);
      const parts = [
        res.updatedPaths.length > 0 && `${res.updatedPaths.length} nota(s)`,
        res.updatedCanvases.length > 0 && `${res.updatedCanvases.length} canvas`,
      ].filter(Boolean);
      if (parts.length > 0) showToast(`Links atualizados em ${parts.join(' e ')}.`);
    } catch {
      showToast('Não foi possível renomear a nota.');
    }
  }

  async function handleDeleteNote(targetPath: string) {
    if (isCanvasPath(targetPath)) return handleDeleteCanvas(targetPath);
    if (!window.confirm(`Mover "${targetPath}" para a lixeira (.trash)?`)) return;
    try {
      await deleteNote(targetPath);
      const nextTree = await refreshMetadata(
        activePathRef.current === targetPath ? null : activePathRef.current,
      );
      if (activePathRef.current === targetPath) {
        const nextFile = firstFileInTree(nextTree);
        if (nextFile) {
          await openNote(nextFile, false);
        } else {
          setActivePath(null);
          activePathRef.current = null;
          setLinkedEvent(null);
          setBacklinks([]);
        }
      }
    } catch {
      showToast('Não foi possível excluir a nota.');
    }
  }

  const handleOpenWikiLink = useCallback(
    async (target: string) => {
      const resolved = resolveTargetToPath(target, notes);
      if (resolved) {
        await openNote(resolved);
        return;
      }
      await handleCreateNote(target);
    },
    [handleCreateNote, notes, openNote],
  );

  const handleOpenEventBadge = useCallback(() => {
    if (typeof window !== 'undefined' && window.innerWidth >= 1024 && linkedEvent) {
      setRightOpen(true);
      setRequestedAgenda((prev) => ({ date: linkedEvent.date, seq: (prev?.seq ?? 0) + 1 }));
    } else {
      setMainView('calendar');
    }
  }, [linkedEvent]);

  const handleOpenEventNote = useCallback(
    async (result: EventNoteResponse) => {
      if (result.created) {
        await refreshMetadata(result.path);
      }
      await openNote(result.path);
    },
    [openNote, refreshMetadata],
  );

  async function handleResolveKeepLocal() {
    if (!conflict) return;
    try {
      const saved = await saveNote(conflict.path, conflict.localContent, conflict.diskHash);
      baseHashRef.current = saved.hash;
      dirtyRef.current = false;
      setSaveStatus('saved');
      setConflict(null);
      await refreshMetadata(conflict.path);
    } catch {
      showToast('Não foi possível sobrescrever. Tente novamente.');
    }
  }

  function handleResolveUseDisk() {
    if (!conflict) return;
    currentContentRef.current = conflict.diskContent;
    baseHashRef.current = conflict.diskHash;
    dirtyRef.current = false;
    setLinkedEvent(extractLinkedEvent(conflict.diskContent));
    setInitialContent(conflict.diskContent);
    setEditorVersion((v) => v + 1);
    setSaveStatus('saved');
    setConflict(null);
  }

  async function handleLogout() {
    if (dirtyRef.current) await persistCurrent();
    await logout().catch(() => {});
    onLogout();
  }

  function goBack() {
    if (historyIdx <= 0) return;
    const prevPath = history[historyIdx - 1];
    if (!prevPath) return;
    setHistoryIdx(historyIdx - 1);
    void openNote(prevPath, false);
  }

  function goForward() {
    if (historyIdx >= history.length - 1) return;
    const nextPath = history[historyIdx + 1];
    if (!nextPath) return;
    setHistoryIdx(historyIdx + 1);
    void openNote(nextPath, false);
  }

  return (
    <div className="flex h-screen overflow-hidden bg-bg text-fg">
      {/* Barra de ícones à esquerda */}
      <nav
        aria-label="Navegação principal"
        className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-line bg-bg-alt py-3"
      >
        <button
          type="button"
          title="Alternar barra lateral"
          aria-label="Alternar barra lateral"
          onClick={() => setLeftOpen((v) => !v)}
          className={iconButton}
        >
          <PanelLeft size={18} />
        </button>
        <button
          type="button"
          title="Notas"
          aria-label="Notas"
          onClick={() => {
            setMainView('notes');
            setLeftTab('files');
            setLeftOpen(true);
          }}
          className={`${iconButton} ${mainView === 'notes' && leftTab === 'files' ? 'bg-hover text-accent' : ''}`}
        >
          <FileText size={18} />
        </button>
        <button
          type="button"
          title="Busca (Cmd+Shift+F)"
          aria-label="Busca"
          onClick={() => {
            setMainView('notes');
            setLeftTab('search');
            setLeftOpen(true);
          }}
          className={`${iconButton} ${mainView === 'notes' && leftTab === 'search' ? 'bg-hover text-accent' : ''}`}
        >
          <Search size={18} />
        </button>
        <button
          type="button"
          title="Abrir rápido (Cmd+O)"
          aria-label="Abrir rápido"
          onClick={() => setSwitcherOpen(true)}
          className={iconButton}
        >
          <Command size={18} />
        </button>
        <button
          type="button"
          title="Grafo"
          aria-label="Grafo"
          onClick={() => setMainView('graph')}
          className={`${iconButton} ${mainView === 'graph' ? 'bg-hover text-accent' : ''}`}
        >
          <Waypoints size={18} />
        </button>
        <button
          type="button"
          title="Calendário"
          aria-label="Calendário"
          onClick={() => setMainView('calendar')}
          className={`${iconButton} ${mainView === 'calendar' ? 'bg-hover text-accent' : ''}`}
        >
          <CalendarDays size={18} />
        </button>
        <button
          type="button"
          title="Configurações"
          aria-label="Configurações"
          onClick={() => setSettingsOpen(true)}
          className={`mt-auto ${iconButton}`}
        >
          <Settings size={18} />
        </button>
        <button
          type="button"
          title="Sair"
          aria-label="Sair"
          onClick={handleLogout}
          className={iconButton}
        >
          <LogOut size={18} />
        </button>
      </nav>

      {/* Painel esquerdo: Drawer no mobile e coluna fixa no desktop */}
      {leftOpen && (mainView === 'notes' || mainView === 'canvas') && (
        <>
          <button
            type="button"
            aria-label="Fechar barra lateral"
            onClick={() => setLeftOpen(false)}
            className="fixed inset-0 left-12 z-20 bg-black/35 md:hidden"
          />
          <aside className="fixed inset-y-0 left-12 z-30 w-64 shrink-0 border-r border-line bg-bg-alt shadow-xl md:static md:z-auto md:shadow-none">
            {leftTab === 'files' ? (
              <FileTree
                tree={tree}
                activePath={mainView === 'canvas' ? canvasPath : activePath}
                onSelect={(p) => {
                  if (window.innerWidth < 768) setLeftOpen(false);
                  void (isCanvasPath(p) ? openCanvas(p) : openNote(p));
                }}
                onOpenTodayNote={() => {
                  if (window.innerWidth < 768) setLeftOpen(false);
                  void handleOpenDailyNote(localTodayIso());
                }}
                onCreateNote={() => void handleCreateNote()}
                onCreateCanvas={() => void handleCreateCanvas()}
                onCreateFolder={() => void handleCreateFolder()}
                onRenameNote={(p) => void handleRenameNote(p)}
                onDeleteNote={(p) => void handleDeleteNote(p)}
              />
            ) : (
              <SearchPanel
                onSelect={(p) => {
                  if (window.innerWidth < 768) setLeftOpen(false);
                  void openNote(p);
                }}
              />
            )}
          </aside>
        </>
      )}

      {/* Área central */}
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {mainView === 'notes' ? (
          <>
            <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line bg-bg px-3 text-sm">
              <button
                type="button"
                title="Voltar"
                aria-label="Voltar"
                disabled={historyIdx <= 0}
                onClick={goBack}
                className="rounded p-1 text-muted hover:bg-hover hover:text-fg disabled:opacity-30"
              >
                <ArrowLeft size={15} />
              </button>
              <button
                type="button"
                title="Avançar"
                aria-label="Avançar"
                disabled={historyIdx >= history.length - 1}
                onClick={goForward}
                className="rounded p-1 text-muted hover:bg-hover hover:text-fg disabled:opacity-30"
              >
                <ArrowRight size={15} />
              </button>

              {activePath ? (
                <>
                  <button
                    type="button"
                    title="Clique para renomear"
                    onClick={() => void handleRenameNote(activePath)}
                    className="truncate rounded px-1.5 py-0.5 font-medium text-fg hover:bg-hover"
                  >
                    {activePath.replace(/\.md$/i, '')}
                  </button>
                  {linkedEvent && (
                    <button
                      type="button"
                      data-testid="event-note-badge"
                      title={
                        linkedEvent.date
                          ? `Evento vinculado (${linkedEvent.date})`
                          : 'Evento vinculado'
                      }
                      onClick={handleOpenEventBadge}
                      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 text-xs font-medium text-accent hover:bg-accent/20"
                    >
                      <CalendarDays size={12} />
                      <span>Evento</span>
                    </button>
                  )}
                </>
              ) : (
                <span className="text-muted">Nenhuma nota aberta</span>
              )}

              <div className="ml-auto flex items-center gap-2">
                {activePath && (
                  <span
                    data-testid="save-status"
                    className={`text-xs ${
                      saveStatus === 'conflict' || saveStatus === 'error'
                        ? 'font-medium text-danger'
                        : 'text-muted'
                    }`}
                  >
                    {STATUS_LABEL[saveStatus]}
                  </span>
                )}
                <button
                  type="button"
                  title={livePreview ? 'Alternar para modo fonte' : 'Alternar para live preview'}
                  aria-label={livePreview ? 'Modo fonte' : 'Live preview'}
                  onClick={() => setLivePreview((v) => !v)}
                  className="flex items-center gap-1 rounded px-2 py-1 text-xs text-muted hover:bg-hover hover:text-fg"
                >
                  {livePreview ? <Eye size={14} /> : <Code2 size={14} />}
                  <span className="hidden sm:inline">{livePreview ? 'Preview' : 'Fonte'}</span>
                </button>
                <button
                  type="button"
                  title="Alternar painel direito"
                  aria-label="Alternar painel direito"
                  onClick={() => setRightOpen((v) => !v)}
                  className="hidden rounded p-1 text-muted hover:bg-hover hover:text-fg lg:inline-flex"
                >
                  <PanelRight size={16} />
                </button>
              </div>
            </header>

            <div className="relative flex-1 overflow-hidden">
              {activePath ? (
                <MarkdownEditor
                  noteKey={`${activePath}#${editorVersion}`}
                  initialContent={initialContent}
                  livePreview={livePreview}
                  notes={notes}
                  tags={tags}
                  onChange={handleEditorChange}
                  onOpenWikiLink={(t) => void handleOpenWikiLink(t)}
                  onUploadError={showToast}
                />
              ) : (
                <div className="grid h-full place-items-center p-8 text-center">
                  <div className="space-y-3">
                    <h1 className="font-reading text-3xl text-fg">Bem-vindo ao Sefer</h1>
                    <p className="text-sm text-muted">
                      Crie uma nota ou pressione Cmd+O para abrir rapidamente.
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleCreateNote()}
                      className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-bg"
                    >
                      Criar primeira nota
                    </button>
                  </div>
                </div>
              )}

              {toast && (
                <div
                  role="status"
                  className="fixed right-5 bottom-5 z-40 rounded-lg border border-line bg-bg-alt px-4 py-2 text-xs text-fg shadow-lg"
                >
                  {toast}
                </div>
              )}
            </div>
          </>
        ) : mainView === 'canvas' && canvasPath ? (
          <CanvasView
            key={`${canvasPath}#${canvasRevision}`}
            path={canvasPath}
            notes={notes}
            onOpenNote={(p) => void openNote(p)}
          />
        ) : mainView === 'graph' ? (
          <GlobalGraphView
            groups={settings.graphGroups ?? []}
            onGroupsChange={handleChangeGraphGroups}
            onSelectNote={(p) => void openNote(p)}
            onCreateNote={(name) => void handleCreateNote(name)}
          />
        ) : (
          <CalendarView
            connectError={oauthReturn?.error}
            hiddenCalendars={settings.hiddenCalendars ?? NO_HIDDEN_CALENDARS}
            onHiddenCalendarsChange={handleChangeHiddenCalendars}
            onOpenEventNote={handleOpenEventNote}
          />
        )}
      </main>

      {/* Painel direito: Grafo local e Backlinks */}
      {rightOpen && mainView === 'notes' && (
        <div className="hidden lg:flex">
          <ContextPanel
            activePath={activePath}
            notes={notes}
            graphRevision={graphRevision}
            backlinks={backlinks}
            hiddenCalendars={settings.hiddenCalendars ?? NO_HIDDEN_CALENDARS}
            requestedAgenda={requestedAgenda}
            onSelect={(p) => void openNote(p)}
            onCreateNote={(name) => void handleCreateNote(name)}
            onSelectDailyDate={(date) => void handleOpenDailyNote(date)}
            onOpenCalendar={() => setMainView('calendar')}
            onOpenEventNote={handleOpenEventNote}
          />
        </div>
      )}

      <QuickSwitcher
        open={switcherOpen}
        notes={notes}
        onClose={() => setSwitcherOpen(false)}
        onSelect={(p) => void openNote(p)}
        onCreate={(name) => void handleCreateNote(name)}
      />

      <SettingsModal
        open={settingsOpen}
        colorScheme={settings.colorScheme}
        activeTheme={
          settings.theme && themes.some((t) => t.name === settings.theme) ? settings.theme : null
        }
        themes={themes}
        snippets={snippets}
        enabledSnippets={settings.enabledSnippets}
        onChangeColorScheme={(mode) => void handleChangeColorScheme(mode)}
        onSelectTheme={(name) => void handleSelectTheme(name)}
        onUploadTheme={(name, css) => void handleUploadTheme(name, css)}
        onDeleteTheme={(name) => void handleDeleteTheme(name)}
        onToggleSnippet={(name, enabled) => void handleToggleSnippet(name, enabled)}
        onSaveSnippet={handleSaveSnippet}
        onLoadSnippetCss={handleLoadSnippetCss}
        onDeleteSnippet={(name) => void handleDeleteSnippet(name)}
        onLoadDailyTemplate={handleLoadDailyTemplate}
        onSaveDailyTemplate={handleSaveDailyTemplate}
        onInvalidThemeFile={showToast}
        onClose={() => setSettingsOpen(false)}
      />

      {conflict && (
        <ConflictModal
          conflict={conflict}
          onKeepLocal={() => void handleResolveKeepLocal()}
          onUseDisk={handleResolveUseDisk}
        />
      )}
    </div>
  );
}
