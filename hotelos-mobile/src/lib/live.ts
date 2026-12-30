import { useEffect } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { mergeIntoCache } from './changes';
import { onlineStore } from './connection';
import { queryClient } from './query';
import { serverStore, socketUrl } from './server';
import { sessionStore, useSession } from './session';
import type { LiveEvent } from './types';

const affects: Record<LiveEvent['type'], string[]> = {
  ready: [],
  'task.created': ['tasks', 'overview', 'rooms', 'guest'], 'task.updated': ['tasks', 'overview', 'rooms', 'guest'],
  'room.updated': ['rooms', 'overview'], 'message.created': ['inbox', 'overview', 'guest'],
  notification: ['notifications'], activity: [], 'suggestion.updated': ['suggestions', 'overview'],
};

/** One socket while signed in and on screen. Events refresh what they touch; reconnecting refreshes everything. */
export function useLive(onEvent: (e: LiveEvent) => void) {
  const s = useSession(); const server = serverStore.use(); const online = onlineStore.use();
  const token = s?.token; const propertyId = s?.propertyId; const waiting = !!s?.user.mustChangePassword;
  useEffect(() => {
    if (!token || !server || !online || waiting) return;
    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined; let flush: ReturnType<typeof setTimeout> | undefined;
    let tries = 0; let stopped = false; let refresh = false; let refused = false;
    const pending = new Set<string>();
    const close = () => { clearTimeout(timer); const old = ws; ws = null; old?.close(); };
    const open = () => {
      clearTimeout(timer);
      if (stopped || ws || refused) return;
      const socket = new WebSocket(socketUrl());
      ws = socket;
      socket.onopen = () => socket.send(JSON.stringify({ type: 'auth', token, propertyId: propertyId ?? undefined }));
      socket.onmessage = (m) => {
        let e: LiveEvent;
        try { e = JSON.parse(String(m.data)) as LiveEvent; } catch { return; }
        if (e.type === 'ready') { tries = 0; if (refresh) void queryClient.invalidateQueries(); refresh = true; return; }
        if (sessionStore.get()?.user.role !== 'guest') {
          if (e.type === 'task.updated') mergeIntoCache('task', e.task);
          if (e.type === 'room.updated') mergeIntoCache('room', e.room);
        }
        (affects[e.type] ?? []).forEach((r) => pending.add(r));
        clearTimeout(flush);
        flush = setTimeout(() => { pending.forEach((r) => void queryClient.invalidateQueries({ queryKey: [r] })); pending.clear(); }, 300);
        onEvent(e);
      };
      socket.onclose = (c) => {
        if (ws !== socket) return;
        ws = null;
        if (c.code === 4401 || c.code === 4403) { refused = true; void queryClient.invalidateQueries(); return; } // the next request says why and moves the person on
        // Jitter, so a whole hotel's phones don't reconnect in the same second.
        if (!stopped && AppState.currentState !== 'background') timer = setTimeout(open, Math.min(30_000, 1000 * 2 ** tries++) * (0.7 + Math.random() * 0.6));
      };
    };
    const onState = (st: AppStateStatus) => {
      if (st === 'active') { tries = 0; open(); } else if (st === 'background') close();
    };
    open();
    const sub = AppState.addEventListener('change', onState);
    return () => { stopped = true; clearTimeout(flush); sub.remove(); close(); };
    // onEvent is read once per connection on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, propertyId, server, online, waiting]);
}
