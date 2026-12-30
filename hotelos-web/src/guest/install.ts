import { useSyncExternalStore } from 'react';

/** Chrome and Edge offer an install prompt; keep it until the guest asks for it. */
interface InstallEvent extends Event { prompt: () => Promise<unknown>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
let waiting: InstallEvent | null = null; const subs = new Set<() => void>();
const set = (e: InstallEvent | null) => { waiting = e; subs.forEach((s) => s()); };
export function captureInstall() {
  const got = (e: Event) => { e.preventDefault(); set(e as InstallEvent); }; const done = () => set(null);
  window.addEventListener('beforeinstallprompt', got); window.addEventListener('appinstalled', done);
  return () => { window.removeEventListener('beforeinstallprompt', got); window.removeEventListener('appinstalled', done); };
}
export function useInstall() {
  const e = useSyncExternalStore((l) => { subs.add(l); return () => { subs.delete(l); }; }, () => waiting);
  const installed = typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches;
  return { installed, prompt: e ? async () => { await e.prompt(); await e.userChoice; set(null); } : null };
}
