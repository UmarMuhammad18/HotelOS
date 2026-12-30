import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router';
import { watchTheme } from '../app/theme';
import { api, ended, setSession } from '../lib/api';
import { brand } from '../lib/brand';
import { queryClient, useConfig, useSession } from '../lib/hooks';
import { Button, Field, Segmented, toast, Mark } from '../ui';
import { landing, toSession, type SignInResult } from './landing';
import './signin.css';

type Side = 'team' | 'guest';
const demos: { as: 'admin' | 'manager' | 'staff' | 'guest'; title: string; text: string }[] = [
  { as: 'manager', title: 'Hotel manager', text: 'The whole shift, plus insights, rates and reviews' },
  { as: 'staff', title: 'Housekeeper', text: 'Rooms to clean and tasks to pick up' },
  { as: 'admin', title: 'Group administrator', text: 'Three hotels, the team and settings' },
  { as: 'guest', title: 'Hotel guest', text: 'What a guest sees on their phone' },
];

export default function SignIn() {
  const session = useSession();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const side: Side = params.get('as') === 'guest' ? 'guest' : 'team';
  const demo = useConfig().data?.demoMode;
  const [busy, setBusy] = useState<string | null>(null);
  const from = (location.state as { from?: unknown } | null)?.from;
  useEffect(watchTheme, []);
  useEffect(() => { document.title = `Sign in | ${brand.name}`; }, []);
  const [over] = useState(() => ended.reason);
  if (session) return <Navigate to={landing(session.user.role, from)} replace />;

  const enter = async (key: string, run: () => Promise<SignInResult>, fail: (m: string) => void) => {
    setBusy(key);
    try { const r = await run(); queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'config' }); setSession(toSession(r)); }
    catch (e) { fail(e instanceof Error ? e.message : 'You are not signed in. Try again.'); } finally { setBusy(null); }
  };

  return (
    <div className="signin">
      <div className="signin__wall" aria-hidden><div className="signin__keys">{Array.from({ length: 48 }, (_, i) => <i key={i} data-gone={[3, 9, 14, 16, 22, 29, 31, 38, 45].includes(i) || undefined} />)}</div></div>
      <main className="signin__main">
        <Link to="/" className="signin__brand"><Mark size={26} />{brand.name}</Link>
        <h1>{side === 'guest' ? 'Open your stay' : 'Sign in'}</h1>
        {over && <p className="signin__over" role="status">{over}</p>}
        <Segmented label="Who is signing in" value={side} options={[{ value: 'team', label: 'Hotel team' }, { value: 'guest', label: 'Guest' }]} onChange={(v) => setParams(v === 'guest' ? { as: 'guest' } : {}, { replace: true, state: location.state })} />
        {side === 'team' ? <Team busy={busy === 'team'} enter={enter} /> : <Guest busy={busy === 'guest'} enter={enter} />}
        {demo && <section className="signin__demo" aria-labelledby="demo"><h2 id="demo">Look around the demo</h2><p>Aldermoor Hotels is a made-up group with made-up guests. Pick who you want to be.</p>
          <ul>{demos.map((d) => <li key={d.as}><button type="button" disabled={busy !== null} aria-busy={busy === d.as || undefined} onClick={() => enter(d.as, () => api('/auth/demo', { body: { as: d.as } }), toast.error)}><b>{d.title}</b><span>{d.text}</span></button></li>)}</ul></section>}
      </main>
    </div>
  );
}

type FormProps = { busy: boolean; enter: (key: string, run: () => Promise<SignInResult>, fail: (m: string) => void) => Promise<void> };
function Team({ busy, enter }: FormProps) {
  const [error, setError] = useState<string | null>(null);
  const [forgot, setForgot] = useState(false);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setError(null);
    const f = new FormData(e.currentTarget);
    enter('team', () => api('/auth/login', { body: { email: String(f.get('email')).trim(), password: String(f.get('password')) } }), setError);
  };
  return <form className="signin__form" onSubmit={submit}>
    <Field label="Work email"><input name="email" type="email" autoComplete="username" required /></Field>
    <Field label="Password" error={error}><input name="password" type="password" autoComplete="current-password" required /></Field>
    <Button type="submit" variant="primary" size="lg" block busy={busy}>{busy ? 'Signing in' : 'Sign in'}</Button>
    <button type="button" className="signin__help" aria-expanded={forgot} onClick={() => setForgot(!forgot)}>Forgotten your password?</button>
    {forgot && <p>Ask your hotel's HotelOS administrator to help you back in.</p>}
  </form>;
}
function Guest({ busy, enter }: FormProps) {
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setError(null);
    const f = new FormData(e.currentTarget);
    enter('guest', () => api('/auth/guest', { body: { bookingRef: String(f.get('ref')).trim(), lastName: String(f.get('last')).trim() } }), setError);
  };
  return <form className="signin__form" onSubmit={submit}>
    <Field label="Booking reference" hint="It is in your confirmation email, for example BK-1234."><input name="ref" autoComplete="off" autoCapitalize="characters" spellCheck={false} required /></Field>
    <Field label="Last name on the booking" error={error}><input name="last" autoComplete="family-name" required /></Field>
    <Button type="submit" variant="primary" size="lg" block busy={busy}>{busy ? 'Opening your stay' : 'Open my stay'}</Button>
    <p>Can't find your reference? The front desk can look it up for you.</p>
  </form>;
}
