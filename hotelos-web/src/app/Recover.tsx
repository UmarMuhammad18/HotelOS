import { Component, lazy, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { api } from '../lib/api';
import { Button, Empty } from '../ui';

type Load = () => Promise<{ default: ComponentType }>;
const KEY = 'hotelos.reloaded';
const reload = () => { try { sessionStorage.setItem(KEY, String(Date.now())); } catch { /* private mode */ } window.location.reload(); };
const justReloaded = () => { try { return Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 60_000; } catch { return true; } };

/** Shown in place of a page whose code did not arrive: the connection dropped, or a new version went live. Reloads by itself once HotelOS answers. */
function Missing() {
  const [busy, setBusy] = useState(false);
  const check = async (byHand: boolean) => {
    if (byHand) setBusy(true);
    try { await api('/health'); if (byHand || !justReloaded()) reload(); } catch { /* still away */ } finally { setBusy(false); }
  };
  useEffect(() => { const t = setInterval(() => void check(false), 5000); return () => clearInterval(t); }, []);
  return <div role="alert"><Empty title="This page didn't load" action={<Button busy={busy} onClick={() => void check(true)}>Try again</Button>}>HotelOS can't be reached right now. The page opens by itself when the connection is back.</Empty></div>;
}
/** A page loaded when it is first opened. `load` can also be called early, so the page is there if the connection drops. */
export const page = (load: Load) => Object.assign(lazy(() => load().catch(() => load()).catch(() => ({ default: Missing }))), { load });

/** Last resort, so a fault in one screen never leaves a blank page. */
export class Recover extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed
      ? <main style={{ padding: 24 }}><Empty title="Something went wrong on this page" action={<Button variant="primary" onClick={reload}>Reload</Button>}>Nothing you saved is lost. Reload to carry on.</Empty></main>
      : this.props.children;
  }
}
