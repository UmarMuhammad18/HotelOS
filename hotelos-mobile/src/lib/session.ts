import { createStore } from './store';
import { readJson, readToken, writeJson, writeToken } from './storage';
import type { Property, Stay, User } from './types';

export interface Session { token: string; user: User; properties: Property[]; stay?: Stay; propertyId: string | null }
const KEY = 'hotelos.session';

/** undefined while the stored session is still being read, null when signed out. */
export const sessionStore = createStore<Session | null | undefined>(undefined);
export const useSession = () => sessionStore.use() ?? null;
/** Why the last session ended, shown once on the sign-in screen. */
export const endedStore = createStore<string | null>(null);

export async function loadSession() {
  const [token, rest] = await Promise.all([readToken(), readJson<Omit<Session, 'token'>>(KEY)]);
  // iOS keeps keychain items after an uninstall; a token without its session is a leftover.
  if (token && !rest) void writeToken(null);
  sessionStore.set(token && rest ? { ...rest, token } : null);
}
export function setSession(s: Session | null) {
  const before = sessionStore.get();
  sessionStore.set(s);
  if (s?.token !== before?.token) void writeToken(s?.token ?? null);
  if (s) { const { token: _token, ...rest } = s; void writeJson(KEY, rest); } else void writeJson(KEY, null);
}
export function useProperty(): Property | null {
  const s = useSession();
  return s?.properties.find((p) => p.id === s.propertyId) ?? s?.properties[0] ?? null;
}
