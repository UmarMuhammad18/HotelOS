import { markOffline, markOnline } from './connection';
import { serverStore } from './server';
import { endedStore, sessionStore, setSession } from './session';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); this.name = 'ApiError'; }
}
export const isOffline = (e: unknown) => e instanceof ApiError && e.status === 0;

type Query = Record<string, string | number | boolean | null | undefined>;
export interface Options { method?: string; body?: unknown; query?: Query; timeoutMs?: number }

/** Calls the API. Staff requests carry the selected property unless the query names one. */
export async function api<T>(path: string, opts: Options = {}): Promise<T> {
  const session = sessionStore.get() ?? null;
  const server = serverStore.get();
  if (!server) throw new ApiError(0, 'no_server', 'Choose the server your hotel uses first.');
  const query: Query = { ...(session && session.user.role !== 'guest' && session.propertyId ? { propertyId: session.propertyId } : {}), ...opts.query };
  const search = Object.entries(query)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&');

  // Corridor wifi often accepts a request and never answers, so give up rather than spin.
  const stop = new AbortController();
  const limit = setTimeout(() => stop.abort(), opts.timeoutMs ?? 12_000);
  let res: Response;
  let data: { error?: { code?: string; message?: string } } | null = null;
  try {
    res = await fetch(`${server}/api${path}${search ? `?${search}` : ''}`, {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      headers: {
        Accept: 'application/json',
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(session ? { Authorization: `Bearer ${session.token}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: stop.signal,
    });
    const text = res.status === 204 ? '' : await res.text();
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  } catch {
    markOffline();
    throw new ApiError(0, 'offline', "Can't reach HotelOS. Check your connection and try again.");
  } finally { clearTimeout(limit); }

  markOnline();
  if (res.ok) return data as T;
  if (res.status === 401 && session && !path.startsWith('/auth') && sessionStore.get()?.token === session.token) {
    endedStore.set('Your sign-in has expired. Sign in again to carry on.');
    setSession(null);
  }
  // The password was reset by an administrator since this phone signed in.
  const now = sessionStore.get();
  if (res.status === 403 && data?.error?.code === 'password_change_required' && now && now.token === session?.token && !now.user.mustChangePassword) setSession({ ...now, user: { ...now.user, mustChangePassword: true } });
  throw new ApiError(res.status, data?.error?.code ?? 'error', data?.error?.message ?? 'Something went wrong. Try again.');
}
