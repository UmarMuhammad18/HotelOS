import { queryClient } from './query';

/** Finds one item in any list already on the phone, so a detail screen can open with no signal. */
export function fromSaved<T extends { id: string }>(resource: 'tasks' | 'rooms', id: string): { item: T; at: number } | null {
  let best: { item: T; at: number } | null = null;
  for (const q of queryClient.getQueryCache().findAll({ queryKey: [resource] })) {
    if (!Array.isArray(q.state.data)) continue;
    const item = (q.state.data as T[]).find((x) => x.id === id);
    if (item && (!best || q.state.dataUpdatedAt > best.at)) best = { item, at: q.state.dataUpdatedAt };
  }
  return best;
}
