export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(`${status} ${code}`);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { 'content-type': 'application/json', ...init.headers },
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'unknown');
  return data as T;
}

export const me = () => request<{ ok: true }>('/api/me');
export const login = (password: string, code: string) =>
  request<{ ok: true }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password, code }),
  });
export const logout = () => request<{ ok: true }>('/api/auth/logout', { method: 'POST' });
