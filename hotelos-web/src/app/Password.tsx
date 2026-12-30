import { useState, type FormEvent } from 'react';
import { api, getSession, setSession } from '../lib/api';
import { queryClient, signOut } from '../lib/hooks';
import { Button, Field, toast } from '../ui';

export function passwordProblem(current: string, next: string, again: string): string | null {
  if (next.length < 10) return 'Use at least 10 characters.';
  if (next === current) return 'Choose a password you are not using now.';
  if (next !== again) return 'The two new passwords do not match.';
  return null;
}

export function PasswordForm({ onDone, forced }: { onDone: () => void; forced?: boolean }) {
  const [v, set] = useState({ current: '', next: '', again: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = (k: keyof typeof v) => ({ value: v[k], onChange: (e: { target: { value: string } }) => { set({ ...v, [k]: e.target.value }); setError(null); }, type: 'password', required: true });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = passwordProblem(v.current, v.next, v.again);
    if (problem) return setError(problem);
    setBusy(true);
    try {
      await api('/me/password', { body: { currentPassword: v.current, newPassword: v.next } });
      const s = getSession();
      if (s) setSession({ ...s, user: { ...s.user, mustChangePassword: false } });
      toast('Password changed');
      onDone();
    } catch (err) { setError(err instanceof Error ? err.message : 'Your password was not changed. Try again.'); } finally { setBusy(false); }
  };
  return (
    <form className="stack" onSubmit={submit}>
      <Field label={forced ? 'Temporary password' : 'Current password'}><input autoComplete="current-password" {...field('current')} /></Field>
      <Field label="New password" hint="At least 10 characters."><input autoComplete="new-password" {...field('next')} /></Field>
      <Field label="New password again" error={error}><input autoComplete="new-password" {...field('again')} /></Field>
      <Button type="submit" variant="primary" busy={busy} block>Change password</Button>
    </form>
  );
}

/** Shown instead of the app until a temporary password is replaced. */
export function ForcedPassword({ name }: { name: string }) {
  return (
    <main className="gate">
      <div className="gate__card stack">
        <h1>Choose your own password</h1>
        <p className="muted">Welcome, {name}. You signed in with a temporary password. Replace it to open HotelOS.</p>
        <PasswordForm forced onDone={() => { void queryClient.resetQueries(); }} />
        <Button variant="quiet" block onClick={signOut}>Sign out</Button>
      </div>
    </main>
  );
}
