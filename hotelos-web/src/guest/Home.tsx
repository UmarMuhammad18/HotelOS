import { Link } from 'react-router';
import { Bath, Copy, MessageCircle, Sparkles, UtensilsCrossed, Wrench } from 'lucide-react';
import { Button, ButtonLink, Skeleton, toast } from '../ui';
import { api } from '../lib/api';
import { useApi, useSend } from '../lib/hooks';
import { copyText } from '../manage/clipboard';
import { day, money } from '../lib/format';
import type { GuestHome, Task } from '../lib/types';
import { canUseStay, daysUntil, greeting, isActive, localDate, progress } from './logic';
import { Emergency, LoadError, useStay } from './shared';

const quick = [{ kind: 'towels', label: 'Fresh towels', Icon: Bath }, { kind: 'cleaning', label: 'Clean my room', Icon: Sparkles }, { kind: 'room_service', label: 'Room service', Icon: UtensilsCrossed }, { kind: 'maintenance', label: 'Something is broken', Icon: Wrench }];

export default function Home() {
  const q = useStay(); const h = q.data;
  if (q.isPending) return <Skeleton height={150} count={3} />;
  if (!h) return <LoadError error={q.error} retry={() => q.refetch()} />;
  return h.stay.status === 'booked' ? <Before h={h} /> : canUseStay(h) ? <During h={h} /> : <After h={h} />;
}

function Hero({ title, children, room }: { title: string; children: React.ReactNode; room?: string | null }) {
  return <section className="g-hero"><div><h1>{title}</h1><p>{children}</p></div>{room && <div className="g-key" role="img" aria-label={`Room ${room}`}><i /><span>{room}</span></div>}</section>;
}
function Wifi({ h }: { h: GuestHome }) {
  const { wifiName, wifiPassword } = h.property;
  if (!wifiName) return null;
  const copy = async () => (await copyText(wifiPassword)) ? toast('Wifi password copied') : toast.error('Copying was blocked. Press and hold the password to copy it.');
  return <div className="g-fact"><dt>Wifi</dt><dd><strong>{wifiName}</strong>{wifiPassword ? <span className="g-pass">{wifiPassword}</span> : <span>No password needed</span>}</dd>{wifiPassword && <dd><Button onClick={copy}><Copy size={16} aria-hidden="true" />Copy<span className="sr-only"> wifi password</span></Button></dd>}</div>;
}

function During({ h }: { h: GuestHome }) {
  const tz = h.property.timezone; const left = daysUntil(h.stay.checkOut, localDate(tz));
  const tasks = useApi<Task[]>('/guest/requests'); const active = (tasks.data ?? []).filter(isActive);
  const dnd = useSend((doNotDisturb: boolean) => api<GuestHome>('/guest/preferences', { method: 'PATCH', body: { doNotDisturb } }), ['guest']);
  const on = dnd.isPending ? dnd.variables : h.doNotDisturb;
  return <>
    <Hero title={`${greeting(tz)}, ${h.guest.firstName}`} room={h.stay.roomNumber}>{left > 1 ? `You're with us until ${day(h.stay.checkOut)}.` : left === 1 ? 'You check out tomorrow.' : left === 0 ? `You check out today, by ${h.property.checkOutTime}.` : 'Your check-out date has passed. Please speak to the front desk.'}</Hero>
    {active.length > 0 && <section aria-labelledby="now"><h2 id="now">In progress</h2><ul className="g-list" aria-live="polite">{active.slice(0, 4).map((t) => { const p = progress(t); return <li key={t.id}><Link to="/stay/requests"><strong>{t.title}</strong><span>{p.label}</span></Link></li>; })}</ul>{active.length > 4 && <Link to="/stay/requests">See all {active.length}</Link>}</section>}
    <section aria-labelledby="need"><h2 id="need">What do you need?</h2>
      <div className="g-quick">{quick.map(({ kind, label, Icon }) => <Link key={kind} to={`/stay/requests?kind=${kind}`}><Icon size={24} strokeWidth={1.75} aria-hidden="true" />{label}</Link>)}</div>
      <div className="g-pair"><ButtonLink to="/stay/requests" size="lg">All requests</ButtonLink><ButtonLink to="/stay/messages" size="lg"><MessageCircle size={18} aria-hidden="true" />Message us</ButtonLink></div></section>
    <section className="g-card" aria-label="Good to know"><dl className="g-facts">
      <Wifi h={h} />
      <div className="g-fact"><dt>Check-out</dt><dd><strong>{h.property.checkOutTime}</strong><span>{day(h.stay.checkOut)}</span></dd><dd><ButtonLink to="/stay/requests?kind=late_checkout">Leave later</ButtonLink></dd></div>
      <div className="g-fact"><dt>Quiet hours</dt><dd><span>{h.property.quietHoursStart} to {h.property.quietHoursEnd}</span></dd></div></dl>
      <label className="g-switch"><span><strong>Do not disturb</strong><span>{on ? 'Staff will not knock or come in to clean.' : 'Turn on to stop knocks and cleaning.'}</span></span>
        <input type="checkbox" role="switch" checked={on} disabled={dnd.isPending} onChange={(e) => dnd.mutate(e.target.checked, { onSuccess: (r) => toast(r.doNotDisturb ? 'Do not disturb is on' : 'Do not disturb is off'), onError: toast.error })} /></label></section>
    <Emergency property={h.property} />
  </>;
}

function Before({ h }: { h: GuestHome }) {
  const n = daysUntil(h.stay.checkIn, localDate(h.property.timezone));
  return <>
    <Hero title={`Hello, ${h.guest.firstName}`} room={null}>{n > 1 ? `We'll see you in ${n} days.` : n === 1 ? "We'll see you tomorrow." : n === 0 ? "We're looking forward to seeing you today." : 'Your booking is waiting at the front desk.'}</Hero>
    <section className="g-card" aria-label="Your booking"><dl className="g-facts">
      <div className="g-fact"><dt>Arrive</dt><dd><strong>{day(h.stay.checkIn)}</strong><span>Rooms are ready from {h.property.checkInTime}</span></dd></div>
      <div className="g-fact"><dt>Leave</dt><dd><strong>{day(h.stay.checkOut)}</strong><span>By {h.property.checkOutTime}, after {h.stay.nights} {h.stay.nights === 1 ? 'night' : 'nights'}</span></dd></div>
      <div className="g-fact"><dt>Booking</dt><dd><strong>{h.stay.bookingRef}</strong><span>Show this when you arrive</span></dd></div></dl></section>
    <section><h2>Before you arrive</h2><p className="g-muted">Tell us how you like your room, or ask a question. Room requests open once you've checked in.</p><div className="g-pair"><ButtonLink to="/stay/details" size="lg" variant="primary">Set preferences</ButtonLink><ButtonLink to="/stay/messages" size="lg">Message us</ButtonLink></div></section>
    <Emergency property={h.property} />
  </>;
}

function After({ h }: { h: GuestHome }) {
  const cancelled = h.stay.status === 'cancelled'; const owed = h.stay.balanceMinor > 0;
  return <>
    <Hero title={cancelled ? 'This booking was cancelled' : `Thank you, ${h.guest.firstName}`}>{cancelled ? 'If that is a surprise, call the front desk and we will look into it.' : `We hope you enjoyed ${h.property.name}. Safe travels.`}</Hero>
    {!cancelled && <section className="g-card g-stack"><h2>{owed ? `${money(h.stay.balanceMinor, h.property.currency)} left to pay` : 'Your bill is settled'}</h2><p className="g-muted">{owed ? 'You can pay from your bill, or contact the front desk.' : 'Your bill stays here if you need it for your records.'}</p>
      <div className="g-pair"><ButtonLink to="/stay/bill" size="lg" variant={owed ? 'primary' : 'secondary'}>See your bill</ButtonLink><ButtonLink to="/stay/bill#review" size="lg" variant={owed ? 'secondary' : 'primary'}>Leave a review</ButtonLink></div></section>}
    <section><h2>Left something behind?</h2><p className="g-muted">Tell us what it is and where you last saw it.</p><ButtonLink to="/stay/messages" size="lg">Message us</ButtonLink></section>
    <Emergency property={h.property} />
  </>;
}
