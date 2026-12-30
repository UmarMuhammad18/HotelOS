import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { focusManager, QueryClient, useMutation, useQuery, useQueryClient, type Query } from '@tanstack/react-query';
import { AppState, Platform } from 'react-native';
import { api, isOffline, type Options } from './api';
import { serverStore } from './server';
import { useSession } from './session';
import type { AppConfig } from './types';

/** How long saved data may be shown while offline: long enough for a weekend off, short enough to stay honest. */
const KEEP = 72 * 3600_000;
export const queryClient = new QueryClient({
  defaultOptions: {
    // Always try. Whether the hotel is reachable is decided by the request itself, not by the wifi icon.
    queries: { staleTime: 15_000, gcTime: KEEP, networkMode: 'always', retry: (n, e) => n < 1 && !isOffline(e), refetchOnReconnect: false },
    mutations: { networkMode: 'always' },
  },
});
const persister = createAsyncStoragePersister({ storage: AsyncStorage, key: 'hotelos.saved', throttleTime: 1500 });
export const persistOptions = {
  persister, maxAge: KEEP, buster: 'v3',
  dehydrateOptions: { shouldDehydrateQuery: (q: Query) => q.state.status === 'success' || q.state.data !== undefined },
};
/** Removes everything saved from this phone about guests, rooms and tasks. */
export async function forgetSavedData() { queryClient.clear(); await persister.removeClient(); }

export function watchFocus() {
  if (Platform.OS === 'web') return () => {};
  const sub = AppState.addEventListener('change', (s) => focusManager.setFocused(s === 'active'));
  return () => sub.remove();
}

/** GET with person and property baked into the key. The first key segment is the resource, so live events can refresh it. */
export function useApi<T>(path: string, query?: Options['query'], enabled = true) {
  const s = useSession();
  return useQuery({
    queryKey: [path.split('/')[1], path, s?.user.id ?? null, s?.propertyId ?? null, query ?? null],
    queryFn: () => api<T>(path, { query }), enabled: enabled && !!s,
  });
}
/** Mutation that refreshes the listed resources afterwards. */
export function useSend<V = void, T = unknown>(run: (v: V) => Promise<T>, refresh: string[]) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: run, onSettled: () => { refresh.forEach((r) => void qc.invalidateQueries({ queryKey: [r] })); } });
}
export function useConfig() {
  const server = serverStore.use();
  return useQuery({ queryKey: ['config', server], queryFn: () => api<AppConfig>('/config'), enabled: !!server, staleTime: 60_000 });
}
