import type { Property, Stay, User } from './types';

const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
const KEY = 'hotelos.session';

export interface Session { token: string; user: User; properties: Property[]; stay?: Stay; propertyId: string | null }

/** Why the last session ended, shown on the sign-in page. */
export const ended = { reason: null as string | null };
let session: Session | null = read();
const listeners = new Set<() => void>();
function read(): Session | null { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; } }
export const getSession = () => session;
export function setSession(s: Session | null) {
  session = s;
  if (s) ended.reason = null;
  try { if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY); } catch { /* private mode */ }
  listeners.forEach((l) => l());
}
export const subscribeSession = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

type Query = Record<string, string | number | boolean | null | undefined>;
/** Calls the API. Staff requests carry the selected property unless `propertyId` is given in the query. */
export async function api<T>(path: string, opts: { method?: string; body?: unknown; query?: Query } = {}): Promise<T> {
  const url = new URL(`${BASE}/api${path}`, window.location.origin);
  const query: Query = { ...(session?.user.role !== 'guest' && session?.propertyId ? { propertyId: session.propertyId } : {}), ...opts.query };
  for (const [k, v] of Object.entries(query)) if (v !== null && v !== undefined && v !== '') url.searchParams.set(k, String(v));
  let res: Response;
  try {
    res = await fetch(url, {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      headers: { ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(session ? { Authorization: `Bearer ${session.token}` } : {}) },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch { throw new ApiError(0, 'offline', "Can't reach HotelOS. Check your connection and try again."); }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && session && !path.startsWith('/auth')) { ended.reason = 'Your sign-in has ended. Sign in again to carry on where you were.'; setSession(null); }
    // An administrator has reset this password since: go straight to choosing a new one.
    if (res.status === 403 && data?.error?.code === 'password_change_required' && session && !session.user.mustChangePassword) setSession({ ...session, user: { ...session.user, mustChangePassword: true } });
    throw new ApiError(res.status, data?.error?.code ?? 'error', data?.error?.message ?? 'Something went wrong. Try again.');
  }
  return data as T;
}
export const wsUrl = () => (BASE || window.location.origin).replace(/^http/, 'ws') + '/ws';
