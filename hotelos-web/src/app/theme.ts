export type Theme = 'light' | 'dark' | 'system';
const KEY = 'hotelos.theme';
const dark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;

export const resolveTheme = (t: Theme, prefersDark: boolean): 'light' | 'dark' => (t === 'system' ? (prefersDark ? 'dark' : 'light') : t);
export function getTheme(): Theme {
  try { const t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : 'system'; } catch { return 'system'; }
}
export function applyTheme(t: Theme = getTheme()) { document.documentElement.dataset.theme = resolveTheme(t, dark()); }
export function setTheme(t: Theme) {
  try { localStorage.setItem(KEY, t); } catch { /* private mode */ }
  applyTheme(t);
}
/** Applies the saved theme and follows the device while it is set to "system". */
export function watchTheme() {
  applyTheme();
  const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
  const on = () => applyTheme();
  mq?.addEventListener('change', on);
  return () => mq?.removeEventListener('change', on);
}
