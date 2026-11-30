export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly body: Record<string, unknown>;

  constructor(status: number, code: string, body: Record<string, unknown> = {}) {
    super(`${status} ${code}`);
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

export type TreeNode =
  | { type: 'folder'; name: string; path: string; children: TreeNode[] }
  | { type: 'file'; name: string; path: string };

export type NoteSummary = {
  path: string;
  title: string;
  aliases: string[];
  mtimeMs: number;
};

export type NoteFile = {
  path: string;
  content: string;
  hash: string;
  mtimeMs: number;
};

export type SearchHit = {
  path: string;
  title: string;
  snippet: string;
};

export type Backlink = {
  sourcePath: string;
  sourceTitle: string;
  lineNumber: number;
  lineText: string;
};

export type TagCount = {
  tag: string;
  count: number;
};

export type GraphNode = {
  id: string;
  label: string;
  path: string | null;
  folder: string;
  tags: string[];
  exists: boolean;
  degree: number;
  eventId: string | null;
};

export type GraphEdge = {
  source: string;
  target: string;
};

export type GraphData = {
  nodes: GraphNode[];
  edges: GraphEdge[];
};

export type ColorScheme = 'system' | 'light' | 'dark';

export type GraphColorGroupSetting = {
  id: string;
  query: string;
  color: string;
};

export type VaultSettings = {
  colorScheme: ColorScheme;
  theme: string | null;
  enabledSnippets: string[];
  graphGroups?: GraphColorGroupSetting[];
  hiddenCalendars?: string[];
};

export type CssAsset = {
  name: string;
  filename: string;
};

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const isForm = init.body instanceof FormData;
  const res = await fetch(path, {
    ...init,
    headers: isForm ? init.headers : { 'content-type': 'application/json', ...init.headers },
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(res.status, typeof data.error === 'string' ? data.error : 'unknown', data);
  }
  return data as T;
}

export const me = () => request<{ ok: true }>('/api/me');
export const login = (password: string, code: string) =>
  request<{ ok: true }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password, code }),
  });
export const logout = () => request<{ ok: true }>('/api/auth/logout', { method: 'POST' });

export const fetchTree = () => request<{ tree: TreeNode[] }>('/api/tree');
export const fetchNotes = () => request<{ notes: NoteSummary[] }>('/api/notes');
export const fetchTags = () => request<{ tags: TagCount[] }>('/api/tags');

export const fetchNote = (notePath: string) =>
  request<NoteFile>(`/api/note?path=${encodeURIComponent(notePath)}`);

export const saveNote = (notePath: string, content: string, baseHash?: string | null) =>
  request<{ path: string; hash: string; mtimeMs: number }>(
    `/api/note?path=${encodeURIComponent(notePath)}`,
    {
      method: 'PUT',
      body: JSON.stringify({ content, baseHash }),
    },
  );

export const fetchCanvas = (canvasPath: string) =>
  request<NoteFile>(`/api/canvas?path=${encodeURIComponent(canvasPath)}`);

export const saveCanvas = (canvasPath: string, content: string, baseHash?: string | null) =>
  request<{ path: string; hash: string; mtimeMs: number }>(
    `/api/canvas?path=${encodeURIComponent(canvasPath)}`,
    { method: 'PUT', body: JSON.stringify({ content, baseHash }) },
  );

export const deleteCanvas = (canvasPath: string) =>
  request<{ ok: true }>(`/api/canvas?path=${encodeURIComponent(canvasPath)}`, {
    method: 'DELETE',
  });

export const renameCanvas = (from: string, to: string) =>
  request<{ path: string }>('/api/canvas/rename', {
    method: 'POST',
    body: JSON.stringify({ from, to }),
  });

export const deleteNote = (notePath: string) =>
  request<{ ok: true }>(`/api/note?path=${encodeURIComponent(notePath)}`, {
    method: 'DELETE',
  });

export const renameNote = (from: string, to: string) =>
  request<{ path: string; updatedPaths: string[]; updatedCanvases: string[] }>(
    '/api/notes/rename',
    {
      method: 'POST',
      body: JSON.stringify({ from, to }),
    },
  );

export const createFolder = (folderPath: string) =>
  request<{ path: string }>('/api/folders', {
    method: 'POST',
    body: JSON.stringify({ path: folderPath }),
  });

export const searchNotes = (query: string) =>
  request<{ results: SearchHit[] }>(`/api/search?q=${encodeURIComponent(query)}`);

export const fetchBacklinks = (notePath: string) =>
  request<{ backlinks: Backlink[] }>(`/api/backlinks?path=${encodeURIComponent(notePath)}`);

export const fetchGraph = (options?: { center?: string; depth?: number; unresolved?: boolean }) => {
  const params = new URLSearchParams();
  if (options?.center) params.set('center', options.center);
  if (options?.depth !== undefined) params.set('depth', String(options.depth));
  if (options?.unresolved === false) params.set('unresolved', 'false');
  const qs = params.toString();
  return request<GraphData>(qs ? `/api/graph?${qs}` : '/api/graph');
};

export const uploadAttachment = (file: File) => {
  const form = new FormData();
  form.append('file', file);
  return request<{ path: string; filename: string }>('/api/attachments', {
    method: 'POST',
    body: form,
  });
};

export const fetchSettings = () => request<{ settings: VaultSettings }>('/api/settings');

export const updateSettings = (patch: Partial<VaultSettings>) =>
  request<{ settings: VaultSettings }>('/api/settings', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });

async function fetchCssText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new ApiError(res.status, res.status === 404 ? 'not_found' : 'unknown');
  }
  return res.text();
}

export const fetchThemes = () => request<{ themes: CssAsset[] }>('/api/themes');

export const fetchThemeCss = (name: string) =>
  fetchCssText(`/api/themes/${encodeURIComponent(name)}`);

export const saveTheme = (name: string, css: string) =>
  request<{ theme: CssAsset }>(`/api/themes/${encodeURIComponent(name)}`, {
    method: 'PUT',
    body: JSON.stringify({ css }),
  });

export const deleteTheme = (name: string) =>
  request<{ ok: true }>(`/api/themes/${encodeURIComponent(name)}`, {
    method: 'DELETE',
  });

export const fetchSnippets = () => request<{ snippets: CssAsset[] }>('/api/snippets');

export const fetchSnippetCss = (name: string) =>
  fetchCssText(`/api/snippets/${encodeURIComponent(name)}`);

export const saveSnippet = (name: string, css: string) =>
  request<{ snippet: CssAsset }>(`/api/snippets/${encodeURIComponent(name)}`, {
    method: 'PUT',
    body: JSON.stringify({ css }),
  });

export const deleteSnippet = (name: string) =>
  request<{ ok: true }>(`/api/snippets/${encodeURIComponent(name)}`, {
    method: 'DELETE',
  });

export type GoogleStatus = { configured: boolean; connected: boolean; email: string | null };

export type Calendar = { id: string; name: string; color: string; primary: boolean };

export type CalendarEvent = {
  id: string;
  calendarId: string;
  title: string;
  description: string;
  allDay: boolean;
  /** `AAAA-MM-DD` em eventos de dia inteiro (fim exclusivo); ISO 8601 com fuso nos demais. */
  start: string;
  end: string;
  recurring: boolean;
  notePath?: string | null;
};

export type EventInput = Omit<CalendarEvent, 'id' | 'recurring' | 'notePath'>;

export type EventNoteResponse = {
  path: string;
  created: boolean;
  note: NoteFile;
};

export type DailyNoteResponse = {
  note: NoteFile;
  created: boolean;
  eventsUnavailable: boolean;
};

export type DailyTemplateResponse = {
  content: string;
  isCustom: boolean;
};

export function localTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

export const fetchGoogleStatus = () => request<GoogleStatus>('/api/google/status');
export const disconnectGoogle = () =>
  request<{ ok: true }>('/api/google/disconnect', { method: 'POST' });
export const GOOGLE_CONNECT_URL = '/api/google/connect';
export const fetchCalendars = () => request<{ calendars: Calendar[] }>('/api/calendar/calendars');
export const fetchCalendarEvents = (from: string, to: string) =>
  request<{ events: CalendarEvent[]; stale: boolean }>(
    `/api/calendar/events?${new URLSearchParams({ from, to })}`,
  );
export const createCalendarEvent = (input: EventInput) =>
  request<{ event: CalendarEvent }>('/api/calendar/events', {
    method: 'POST',
    body: JSON.stringify(input),
  });
export const updateCalendarEvent = (id: string, input: EventInput) =>
  request<{ event: CalendarEvent }>(`/api/calendar/events/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
export const deleteCalendarEvent = (id: string, calendarId: string) =>
  request<{ ok: true }>(
    `/api/calendar/events/${encodeURIComponent(id)}?${new URLSearchParams({ calendarId })}`,
    { method: 'DELETE' },
  );
export const openOrCreateEventNote = (event: CalendarEvent, timeZone = localTimeZone()) =>
  request<EventNoteResponse>(`/api/calendar/events/${encodeURIComponent(event.id)}/note`, {
    method: 'POST',
    body: JSON.stringify({
      calendarId: event.calendarId,
      timeZone,
      title: event.title,
      description: event.description,
      allDay: event.allDay,
      start: event.start,
      end: event.end,
    }),
  });
export const openDailyNote = (date: string, timeZone = localTimeZone()) =>
  request<DailyNoteResponse>(`/api/daily/${encodeURIComponent(date)}`, {
    method: 'POST',
    body: JSON.stringify(timeZone ? { timeZone } : {}),
  });
export const fetchDailyTemplate = () => request<DailyTemplateResponse>('/api/templates/daily');
export const saveDailyTemplate = (content: string) =>
  request<{ ok: true }>('/api/templates/daily', {
    method: 'PUT',
    body: JSON.stringify({ content }),
  });
