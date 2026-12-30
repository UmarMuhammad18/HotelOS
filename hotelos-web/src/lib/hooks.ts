import { useEffect, useSyncExternalStore } from 'react';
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
  ready: [], 'task.created': ['tasks', 'overview', 'rooms', 'guests', 'guest'], 'task.updated': ['tasks', 'overview', 'rooms', 'guests', 'guest'],
  'room.updated': ['rooms', 'overview'], 'message.created': ['inbox', 'overview', 'guest'], notification: ['notifications'],
  activity: ['activity'], 'suggestion.updated': ['suggestions', 'overview'],
};
/** One socket per signed-in shell. Live events mark matching queries stale. */
export function useLive(onEvent?: (e: LiveEvent) => void) {
  const s = useSession(); const qc = useQueryClient(); const token = s?.token; const propertyId = s?.propertyId;
  useEffect(() => {
    if (!token) return;
    let ws: WebSocket | null = null; let timer = 0; let tries = 0; let stopped = false;
    const pending = new Set<string>(); let flush = 0;
    const open = () => {
      ws = new WebSocket(wsUrl());
      ws.onopen = () => ws?.send(JSON.stringify({ type: 'auth', token, propertyId: propertyId ?? undefined }));
      ws.onmessage = (m) => {
        const e = JSON.parse(m.data) as LiveEvent;
        if (e.type === 'ready') { if (tries) qc.invalidateQueries(); tries = 0; }
        (affects[e.type] ?? []).forEach((r) => pending.add(r));
        clearTimeout(flush); flush = window.setTimeout(() => { pending.forEach((r) => qc.invalidateQueries({ queryKey: [r] })); pending.clear(); }, 250);
        onEvent?.(e);
      };
      ws.onclose = (c) => { if (!stopped && c.code !== 4401) timer = window.setTimeout(open, Math.min(30_000, 1000 * 2 ** tries++)); };
    };
    open();
    return () => { stopped = true; clearTimeout(timer); clearTimeout(flush); ws?.close(); };
    // onEvent is intentionally read once per connection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, propertyId, qc]);
}
