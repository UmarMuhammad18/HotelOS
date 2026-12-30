import { useEffect, useState, useSyncExternalStore } from 'react';
import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, getSession, setSession, subscribeSession, wsUrl } from './api';
import type { AppConfig, LiveEvent } from './types';

export const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1 } } });
export const useSession = () => useSyncExternalStore(subscribeSession, getSession);
export const useProperty = () => { const s = useSession(); return s?.properties.find((p) => p.id === s.propertyId) ?? s?.properties[0] ?? null; };
export function selectProperty(id: string) { const s = getSession(); if (s) { setSession({ ...s, propertyId: id }); queryClient.clear(); } }
export function signOut() { setSession(null); queryClient.clear(); }
export const useConfig = () => useQuery({ queryKey: ['config'], queryFn: () => api<AppConfig>('/config'), staleTime: Infinity });

/** GET with the property baked into the cache key. First key segment = resource, so live events can refresh it. */
export function useApi<T>(path: string, query?: Record<string, string | number | undefined>, enabled = true) {
  const s = useSession();
  return useQuery({ queryKey: [path.split('/')[1], path, s?.propertyId ?? null, query ?? null], queryFn: () => api<T>(path, { query }), enabled });
}
/** Mutation that refreshes the listed resources (first path segments) afterwards. */
export function useSend<TVars, TOut = unknown>(run: (v: TVars) => Promise<TOut>, refresh: string[]) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: run, onSettled: () => Promise.all(refresh.map((r) => qc.invalidateQueries({ queryKey: [r] }))) });
}

const affects: Record<LiveEvent['type'], string[]> = {
  ready: [], 'task.created': ['tasks', 'overview', 'rooms', 'guests', 'guest', 'stays'], 'task.updated': ['tasks', 'overview', 'rooms', 'guests', 'guest', 'stays'],
  'room.updated': ['rooms', 'overview'], 'message.created': ['inbox', 'overview', 'guest'], notification: ['notifications'],
  activity: ['activity', 'stays'], 'suggestion.updated': ['suggestions', 'overview'],
};
/** One socket per signed-in shell. Live events mark matching queries stale. Returns true while HotelOS cannot be reached. */
export function useLive(onEvent?: (e: LiveEvent) => void) {
  const s = useSession(); const qc = useQueryClient(); const token = s?.token; const propertyId = s?.propertyId;
  const [lost, setLost] = useState(false);
  useEffect(() => {
    if (!token) return;
    let ws: WebSocket | null = null; let timer = 0; let tries = 0; let stopped = false; let late = 0;
    const pending = new Set<string>(); let flush = 0;
    const open = () => {
      clearTimeout(timer);
      ws = new WebSocket(wsUrl());
      ws.onopen = () => ws?.send(JSON.stringify({ type: 'auth', token, propertyId: propertyId ?? undefined }));
      ws.onmessage = (m) => {
        const e = JSON.parse(m.data) as LiveEvent;
        if (e.type === 'ready') { clearTimeout(late); late = 0; setLost(false); if (tries) qc.invalidateQueries(); tries = 0; }
        (affects[e.type] ?? []).forEach((r) => pending.add(r));
        clearTimeout(flush); flush = window.setTimeout(() => { pending.forEach((r) => qc.invalidateQueries({ queryKey: [r] })); pending.clear(); }, 250);
        onEvent?.(e);
      };
      ws.onclose = (c) => {
        ws = null;
        if (stopped) return;
        // Signed out or a password was reset elsewhere: ask the API, which says which and moves the person on.
        if (c.code === 4401 || c.code === 4403) { qc.invalidateQueries(); return; }
        // A blip of a few seconds is not worth a warning.
        late ||= window.setTimeout(() => setLost(true), 4000);
        timer = window.setTimeout(open, Math.min(15_000, 1000 * 2 ** tries++));
      };
    };
    open();
    const now = () => { if (!ws && !stopped && tries) open(); };
    window.addEventListener('online', now); window.addEventListener('focus', now);
    return () => { stopped = true; window.removeEventListener('online', now); window.removeEventListener('focus', now); clearTimeout(timer); clearTimeout(late); setLost(false); clearTimeout(flush); ws?.close(); };
    // onEvent is intentionally read once per connection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, propertyId, qc]);
  return lost;
}
