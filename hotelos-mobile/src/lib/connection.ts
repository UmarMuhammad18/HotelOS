import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';
import { createStore } from './store';
import { serverStore } from './server';

/** Whether we can actually reach HotelOS, which is not the same as having a wifi bar. */
export const onlineStore = createStore(true);

let timer: ReturnType<typeof setTimeout> | undefined;
let wait = 4000;

export function markOnline() { clearTimeout(timer); timer = undefined; wait = 4000; onlineStore.set(true); }
export function markOffline() { onlineStore.set(false); if (!timer) timer = setTimeout(probe, wait); }

export async function probe() {
  clearTimeout(timer); timer = undefined;
  if (AppState.currentState === 'background') { timer = setTimeout(probe, 30_000); return; }
  const stop = new AbortController();
  const limit = setTimeout(() => stop.abort(), 6000);
  try {
    const res = await fetch(`${serverStore.get()}/api/health`, { signal: stop.signal });
    if (res.ok) { markOnline(); return; }
  } catch { /* still unreachable */ } finally { clearTimeout(limit); }
  wait = Math.min(30_000, wait * 1.6);
  markOffline();
}

export function watchConnection() {
  const net = NetInfo.addEventListener((s) => {
    if (s.isConnected === false) markOffline();
    else if (!onlineStore.get()) void probe();
  });
  const app = AppState.addEventListener('change', (s) => { if (s === 'active' && !onlineStore.get()) { wait = 4000; void probe(); } });
  return () => { net(); app.remove(); clearTimeout(timer); timer = undefined; };
}
