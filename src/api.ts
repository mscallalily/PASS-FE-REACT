// Thin client for SIS-BE-LARAVEL. Only a short-lived administrator token is kept (sessionStorage, cleared on sign-out);
// no database credentials, API keys or webhook secrets ever reach the browser.
const BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') || 'http://127.0.0.1:8100';
const TOKEN_KEY = 'sis_admin_token';

export const token = {
  get: () => sessionStorage.getItem(TOKEN_KEY),
  set: (value: string) => sessionStorage.setItem(TOKEN_KEY, value),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
};

export class ApiError extends Error {
  status: number;
  errors: Record<string, string[]>;
  constructor(status: number, message: string, errors: Record<string, string[]> = {}) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}

let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (handler: () => void) => { onUnauthorized = handler; };

export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const current = token.get();
  if (current) headers.Authorization = `Bearer ${current}`;

  let response: Response;
  try {
    response = await fetch(`${BASE}/api/admin${path}`, {
      method: options.method ?? 'GET', headers, body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError(0, 'The SIS backend could not be reached.');
  }
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && path !== '/login') {
    token.clear();
    onUnauthorized();
  }
  if (!response.ok) throw new ApiError(response.status, data.message ?? `Request failed (HTTP ${response.status}).`, data.errors ?? {});
  return data as T;
}

/** Builds "?a=1&b=2" from non-empty values. */
export function query(params: Record<string, string | number | null | undefined>): string {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v !== null && v !== undefined && v !== '') q.set(k, String(v)); });
  const s = q.toString();
  return s ? `?${s}` : '';
}
