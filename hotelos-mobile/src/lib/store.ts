import { useSyncExternalStore } from 'react';

/** A tiny observable value. Enough for session, connection and settings; server data lives in React Query. */
export function createStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  const get = () => value;
  const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
  return {
    get,
    subscribe,
    set(next: T) { if (Object.is(next, value)) return; value = next; listeners.forEach((l) => l()); },
    use: () => useSyncExternalStore(subscribe, get, get),
  };
}
