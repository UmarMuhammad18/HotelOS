import { api } from './api';
import { queue } from './changes';
import { forgetSavedData, queryClient } from './query';
import { refreshPush, turnOffPush } from './push';
import { endedStore, sessionStore, setSession, type Session } from './session';
import type { Property, Role, Stay, User } from './types';

interface Reply { token: string; user: User; properties?: Property[]; stay?: Stay }
async function begin(r: Reply): Promise<Session> {
  await forgetSavedData();
  const s: Session = { token: r.token, user: r.user, properties: r.properties ?? [], stay: r.stay, propertyId: r.properties?.[0]?.id ?? r.stay?.propertyId ?? null };
  endedStore.set(null);
  setSession(s);
  queue.setUser(r.user.id);
  void queue.flush();
  void refreshPush();
  return s;
}
export const signIn = async (email: string, password: string) => begin(await api<Reply>('/auth/login', { body: { email: email.trim(), password } }));
export const signInGuest = async (bookingRef: string, lastName: string) => begin(await api<Reply>('/auth/guest', { body: { bookingRef: bookingRef.trim(), lastName: lastName.trim() } }));
export const signInDemo = async (as: Role) => begin(await api<Reply>('/auth/demo', { body: { as } }));

export async function signOut() {
  await turnOffPush();
  queue.setUser(null);
  setSession(null);
  await forgetSavedData();
}
export function selectProperty(id: string) {
  const s = sessionStore.get();
  if (!s || s.propertyId === id) return;
  setSession({ ...s, propertyId: id });
  void queryClient.invalidateQueries();
}
/** Picks up role, property and wifi changes made since the last sign-in. */
export async function refreshMe() {
  const before = sessionStore.get(); if (!before) return;
  const me = await api<Omit<Reply, 'token'>>('/me', { query: { propertyId: undefined } }).catch(() => null);
  const s = sessionStore.get();
  if (!me || !s || s.token !== before.token) return;
  const properties = me.properties ?? s.properties;
  setSession({ ...s, user: me.user, properties, stay: me.stay ?? s.stay, propertyId: s.user.role === 'guest' || properties.some((p) => p.id === s.propertyId) ? s.propertyId : properties[0]?.id ?? null });
}
