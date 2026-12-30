import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api, ApiError } from '../lib/api';
import { brand } from '../lib/brand';
import { Button, Field } from '../ui';
import { DemoLink, useHasDemo } from './DemoLink';
import { useMeta } from './useMeta';

type Values = { name: string; email: string; company: string; rooms: string; message: string; website: string };
type Errors = Partial<Record<keyof Values, string>>;
const empty: Values = { name: '', email: '', company: '', rooms: '', message: '', website: '' };

function check(v: Values): Errors {
  const e: Errors = {};
  if (!v.name.trim()) e.name = 'Enter your name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) e.email = 'Enter a work email we can reply to, like name@hotel.com.';
  if (!v.company.trim()) e.company = 'Enter your hotel or group.';
  if (v.rooms.trim() && !(Number.isInteger(Number(v.rooms)) && Number(v.rooms) > 0 && Number(v.rooms) <= 100000)) e.rooms = 'Enter a whole number of rooms, or leave it blank.';
  return e;
}

export default function Demo() {
  useMeta(`Book a walkthrough: ${brand.name}`, 'Tell us about your hotels and we will show you HotelOS working through the requests your teams handle.');
  const demo = useHasDemo();
  const [v, setV] = useState(empty);
  const [errors, setErrors] = useState<Errors>({});
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [failed, setFailed] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const bind = (k: keyof Values) => ({ name: k, value: v[k], onChange: (e: { target: { value: string } }) => { setV({ ...v, [k]: e.target.value }); if (errors[k]) setErrors({ ...errors, [k]: undefined }); } });

  async function submit(e: FormEvent) {
    e.preventDefault(); setFailed(null);
    const found = check(v); setErrors(found);
    const first = (Object.keys(empty) as (keyof Values)[]).find((k) => found[k]);
    if (first) { form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus(); return; }
    setState('busy');
    try {
      await api('/leads', { body: { name: v.name.trim(), email: v.email.trim(), company: v.company.trim(), ...(v.rooms.trim() ? { rooms: Number(v.rooms) } : {}), ...(v.message.trim() ? { message: v.message.trim() } : {}), website: v.website } });
      setState('sent');
    } catch (err) {
      setState('idle');
      setFailed(err instanceof ApiError && err.status >= 400 && err.status < 500 ? err.message : 'Your details weren’t sent. They’re still in the form, so check your connection and send them again.');
    }
  }

  return <div className="mk-page"><div className="mk-wrap demo">
    <div className="demo-copy"><h1>Book a walkthrough</h1><p>We’ll show you HotelOS handling the requests your teams get every day, and answer questions about your PMS and your properties.</p>
      <h2>Bring along</h2><ul><li>Whoever runs operations day to day</li><li>The name of your PMS</li><li>One request that went wrong recently</li></ul>
      {demo && <p>Prefer to look on your own first? <Link to="/sign-in">Open the live demo</Link>. You don’t need to fill this in.</p>}
      {brand.contactEmail && <p>Or email <a href={`mailto:${brand.contactEmail}`}>{brand.contactEmail}</a>.</p>}</div>
    {state === 'sent'
      ? <div className="demo-form demo-sent" role="status" tabIndex={-1} ref={(n) => n?.focus()}><h2>Thanks, {v.name.trim().split(/\s+/)[0]}. We have your request.</h2><p>We’ll reply to {v.email.trim()} to arrange a time.{demo && ' While you wait, the live demo is open.'}</p><DemoLink variant="primary" size="lg" /></div>
      : <form ref={form} className="demo-form" onSubmit={submit} noValidate>
        <Field label="Your name" error={errors.name}><input {...bind('name')} autoComplete="name" maxLength={120} required /></Field>
        <Field label="Work email" error={errors.email}><input {...bind('email')} type="email" autoComplete="email" maxLength={200} required /></Field>
        <Field label="Hotel or group" error={errors.company}><input {...bind('company')} autoComplete="organization" maxLength={160} required /></Field>
        <Field label="Total rooms (optional)" error={errors.rooms}><input {...bind('rooms')} inputMode="numeric" maxLength={6} /></Field>
        <Field label="What would you like to fix first? (optional)"><textarea {...bind('message')} rows={4} maxLength={2000} /></Field>
        <div className="demo-trap" aria-hidden="true"><label>Website<input {...bind('website')} tabIndex={-1} autoComplete="off" /></label></div>
        {failed && <p className="demo-fail" role="alert">{failed}</p>}
        <Button type="submit" variant="primary" size="lg" busy={state === 'busy'}>{state === 'busy' ? 'Sending' : 'Request a walkthrough'}</Button>
        <p className="demo-note">We use these details only to reply to you. See <Link to="/privacy">privacy</Link>.</p>
      </form>}
  </div></div>;
}
