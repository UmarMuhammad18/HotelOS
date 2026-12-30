import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';

/** Room and task sheets live in the address (?room=, ?task=), so any page can open one, links work, and Back closes it. */
export function useSheets() {
  const [params, set] = useSearchParams();
  const change = (edit: (p: URLSearchParams) => void, replace = false) => set((old) => { const p = new URLSearchParams(old); edit(p); return p; }, { replace, preventScrollReset: true });
  const close = (key: string) => () => { if (new URLSearchParams(window.location.search).has(key)) change((p) => p.delete(key), true); };
  return {
    roomId: params.get('room'), taskId: params.get('task'),
    openRoom: (id: string) => change((p) => { p.delete('task'); p.set('room', id); }),
    openTask: (id: string) => change((p) => p.set('task', id)),
    closeRoom: close('room'), closeTask: close('task'),
  };
}

/** Filters kept in the address. An empty value removes the key. */
export function useFilters() {
  const [params, set] = useSearchParams();
  return {
    get: (k: string) => params.get(k) ?? '',
    put: (values: Record<string, string>) => set((old) => { const p = new URLSearchParams(old); Object.entries(values).forEach(([k, v]) => (v ? p.set(k, v) : p.delete(k))); return p; }, { replace: true, preventScrollReset: true }),
  };
}

/** Give to `ref` on the field a dialog should start on. A dialog moves focus as it opens, so this waits for it. */
export const startHere = (el: HTMLElement | null) => { if (el) setTimeout(() => el.focus(), 40); };

export function useDebounced<T>(value: T, ms = 250) {
  const [v, set] = useState(value);
  useEffect(() => { const t = setTimeout(() => set(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}
/** Keeps showing the last list while the next one loads, so a filter change does not blank the page. */
export function useLast<T>(data: T | undefined) {
  const last = useRef(data);
  if (data !== undefined) last.current = data;
  return last.current;
}
