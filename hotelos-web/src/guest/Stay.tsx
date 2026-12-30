import { useState } from 'react';
import { Button, Field, Segmented, Skeleton, toast } from '../ui';
import { api } from '../lib/api';
import { signOut, useSend } from '../lib/hooks';
import { day } from '../lib/format';
import type { GuestHome } from '../lib/types';
import { useInstall } from './install';
import { telHref } from './logic';
import { LoadError, Title, useStay } from './shared';

const prefs: Record<string, { label: string; hint: string }> = {
  Pillow: { label: 'Pillows', hint: 'Soft, firm, or feather-free' }, 'Room temperature': { label: 'Room temperature', hint: 'For example, 19°C' },
  Diet: { label: 'Food and allergies', hint: 'So the kitchen knows before you order' }, Housekeeping: { label: 'Cleaning', hint: 'For example, after 11' },
};
const labelFor = (k: string) => prefs[k]?.label ?? (() => { const t = k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); })();
/** The languages the API accepts. */
const languages = ['en', 'ar', 'da', 'de', 'el', 'es', 'fi', 'fr', 'he', 'hi', 'it', 'ja', 'ko', 'nl', 'no', 'pl', 'pt', 'ru', 'sv', 'tr', 'ur', 'zh'];
const languageName = (c: string) => { try { return new Intl.DisplayNames([c], { type: 'language' }).of(c) ?? c; } catch { return c; } };
const roomType = { standard: 'Standard', deluxe: 'Deluxe', suite: 'Suite' };

export default function Stay() {
  const q = useStay(); const h = q.data;
  if (q.isPending) return <Skeleton height={150} count={3} />;
  if (!h) return <LoadError error={q.error} retry={() => q.refetch()} />;
  const s = h.stay;
  const facts: [string, string][] = [['Name', h.guest.name], ['Booking', s.bookingRef], ['Room', s.roomNumber ? `${s.roomNumber}, ${roomType[s.roomType].toLowerCase()}` : `${roomType[s.roomType]}, number given at check-in`], ['Arrive', `${day(s.checkIn)}, from ${h.property.checkInTime}`], ['Leave', `${day(s.checkOut)}, by ${h.property.checkOutTime}`], ['Nights', String(s.nights)], ['Adults', String(s.adults)]];
  return <>
    <Title>Your details</Title>
    <section className="g-card"><dl className="g-plain">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}{h.property.phone && <div><dt>Front desk</dt><dd><a href={telHref(h.property.phone)}>{h.property.phone}</a></dd></div>}</dl></section>
    {s.status !== 'cancelled' && <Preferences h={h} />}
    <Device />
    <section className="g-stack"><Button size="lg" block onClick={signOut}>Sign out</Button><p className="g-muted g-small">Signing out doesn't check you out.</p></section>
  </>;
}

function Preferences({ h }: { h: GuestHome }) {
  const keys = [...new Set([...Object.keys(prefs), ...Object.keys(h.guest.preferences)])]; const start = Object.fromEntries(keys.map((k) => [k, h.guest.preferences[k] ?? '']));
  const [f, set] = useState<Record<string, string>>(start); const [language, setLanguage] = useState(h.guest.language || 'en');
  const changed = language !== (h.guest.language || 'en') || keys.some((k) => (f[k] ?? '') !== start[k]);
  const save = useSend(() => api<GuestHome>('/guest/preferences', { method: 'PATCH', body: { language, preferences: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v)) } }), ['guest']);
  return (
    <form className="g-card g-stack" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: () => toast('Preferences saved'), onError: toast.error }); }}>
      <div><h2>How you like things</h2><p className="g-muted">The hotel team can see these. For a serious allergy, tell the restaurant each time you order too.</p></div>
      {keys.map((k) => <Field key={k} label={labelFor(k)} hint={prefs[k]?.hint}><input maxLength={200} value={f[k] ?? ''} onChange={(e) => set({ ...f, [k]: e.target.value })} /></Field>)}
      <Field label="Language you prefer" hint="So staff know how best to speak with you. These pages are in English."><select value={language} onChange={(e) => setLanguage(e.target.value)}>{[...new Set([language, ...languages])].map((c) => <option key={c} value={c} lang={c}>{languageName(c)}</option>)}</select></Field>
      <Button type="submit" size="lg" block variant="primary" busy={save.isPending} disabled={!changed}>Save preferences</Button>
    </form>
  );
}

function Device() {
  const { installed, prompt } = useInstall(); const [theme, setTheme] = useState<'light' | 'dark'>(() => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'));
  const pick = (t: 'light' | 'dark') => { setTheme(t); document.documentElement.dataset.theme = t; try { localStorage.setItem('hotelos.theme', t); } catch { /* private mode */ } };
  return <section className="g-card g-stack"><h2>On this phone</h2>
    <div className="g-row"><span>Screen</span><Segmented label="Screen" value={theme} onChange={pick} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} /></div>
    {!installed && (prompt ? <Button size="lg" block onClick={() => void prompt()}>Add to home screen</Button> : <p className="g-muted">Keep this page handy: open your browser's share or main menu and choose Add to Home Screen.</p>)}</section>;
}
