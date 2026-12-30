import { useEffect, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { Star } from 'lucide-react';
import { Button, Dialog, Field, Skeleton, toast } from '../ui';
import { api, ApiError } from '../lib/api';
import { useApi, useConfig, useSend } from '../lib/hooks';
import { day, money } from '../lib/format';
import type { Folio, GuestHome, Review, Stay } from '../lib/types';
import { folioByDay, localDate, safePayUrl, telHref } from './logic';
import { LoadError, Title, useStay } from './shared';

export default function Bill() {
  const stay = useStay(); const q = useApi<Folio>('/guest/folio');
  if (stay.isPending || q.isPending) return <Skeleton height={150} count={3} />;
  if (!stay.data || !q.data) return <LoadError error={q.error ?? stay.error} retry={() => { q.refetch(); stay.refetch(); }} />;
  return <Loaded h={stay.data} f={q.data} refetch={() => q.refetch()} />;
}

function Loaded({ h, f, refetch }: { h: GuestHome; f: Folio; refetch: () => void }) {
  const [sp, setSp] = useSearchParams(); const { hash } = useLocation(); const [back] = useState(() => (sp.has('paid') ? 'paid' : sp.has('cancelled') ? 'cancelled' : null));
  const [desk, setDesk] = useState(false); const [leaving, setLeaving] = useState(false); const [due, setDue] = useState(false); const [justLeft, setJustLeft] = useState(false); const [checks, setChecks] = useState(0);
  const cash = (v: number) => money(v, f.currency); const { days, payments } = folioByDay(f); const owed = f.balanceMinor; const review = useRef<HTMLElement>(null);
  const waiting = back === 'paid' && owed > 0 && checks < 10;
  // The bank's confirmation can land a little after the guest does.
  useEffect(() => { if (!waiting) return; const t = setTimeout(() => { setChecks((c) => c + 1); refetch(); }, 3000); return () => clearTimeout(t); }, [waiting, checks, refetch]);
  useEffect(() => { if (back) setSp({}, { replace: true }); /* once, so a refresh does not repeat the notice */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (hash === '#review' || justLeft) review.current?.scrollIntoView({ block: 'start' }); }, [hash, justLeft]);
  const pay = useSend(() => api<{ status: 'redirect'; url: string } | { status: 'pay_at_desk' }>('/guest/folio/pay', { method: 'POST' }), ['guest']);
  const startPay = () => pay.mutate(undefined, { onSuccess: (r) => {
    if (r.status === 'pay_at_desk') { setDue(false); setLeaving(false); setDesk(true); return; }
    const url = safePayUrl(r.url); if (url) window.location.assign(url); else toast.error('The payment page could not be opened. Please pay at the front desk.');
  }, onError: toast.error });
  const out = useSend(() => api<{ stay: Stay; folio: Folio }>('/guest/checkout', { method: 'POST' }), ['guest']);
  const checkOut = () => out.mutate(undefined, { onSuccess: () => { setLeaving(false); setJustLeft(true); toast("You're checked out. Safe travels."); }, onError: (e) => { if (e instanceof ApiError && e.status === 409 && e.code === 'balance_due') setDue(true); else toast.error(e); } });
  const online = useConfig().data?.paymentsEnabled !== false; const early = localDate(h.property.timezone) < h.stay.checkOut;
  // A payment taken at the desk shows here without a refresh.
  useEffect(() => { if (owed <= 0) return; const t = setInterval(refetch, 15_000); return () => clearInterval(t); }, [owed, refetch]);
  const departed = h.stay.status === 'departed'; const inHouse = h.stay.status === 'in_house';
  return <>
    <Title sub={h.stay.roomNumber ? `Room ${h.stay.roomNumber}, ${day(h.stay.checkIn)} to ${day(h.stay.checkOut)}` : undefined}>Your bill</Title>
    <div role="status" className="g-stack">
      {back === 'paid' && (owed <= 0 ? <p className="g-note g-note--ok">Payment received. Thank you.</p> : waiting ? <p className="g-note">Thank you. We're waiting for your bank to confirm the payment. This usually takes under a minute.</p> : <p className="g-note">Your payment hasn't reached your bill yet. If money has left your account, don't pay again. Ask the front desk to check.</p>)}
      {back === 'cancelled' && <p className="g-note">Payment cancelled. You have not been charged.</p>}
      {desk && <p className="g-note">Please pay at the front desk. Online payment isn't available at the moment{h.property.phone && <>. You can call them on <a href={telHref(h.property.phone)}>{h.property.phone}</a></>}.</p>}
    </div>
    <section className="g-card g-total" aria-label="Balance"><p>{owed > 0 ? 'Left to pay' : owed < 0 ? 'In credit' : 'Nothing left to pay'}</p><p className="g-total__sum">{cash(Math.abs(owed))}</p>
      {owed > 0 && !waiting && !online && <p className="g-muted">Pay at the front desk before you leave.</p>}
      {owed > 0 && !waiting && online && <Button size="lg" block variant="primary" busy={pay.isPending} onClick={startPay}>Pay {cash(owed)}</Button>}
      {inHouse && <Button size="lg" block onClick={() => { setDue(false); setLeaving(true); }}>Check out</Button>}
      {departed && <p className="g-muted">You've checked out. Thank you for staying.</p>}</section>
    {(departed || justLeft) && <section ref={review} id="review" className="g-card g-anchor"><ReviewForm stayId={h.stay.id} hotel={h.property.name} /></section>}
    <section aria-labelledby="lines"><h2 id="lines">What's on it</h2>{!f.lines.length ? <p className="g-muted">Nothing has been charged yet.</p> : <div className="g-card g-folio">
      {days.map((d) => <section key={d.date}><h3><span>{day(d.date)}</span><span className="num">{cash(d.totalMinor)}</span></h3><ul>{d.lines.map((l) => <li key={l.id}><span>{l.description}</span><span className="num">{cash(l.amountMinor)}</span></li>)}</ul></section>)}
      {payments.length > 0 && <section><h3><span>Payments</span></h3><ul>{payments.map((l) => <li key={l.id}><span>{l.description}, {day(l.date.slice(0, 10))}</span><span className="num">−{cash(Math.abs(l.amountMinor))}</span></li>)}</ul></section>}
      <dl><div><dt>Total</dt><dd className="num">{cash(f.totalMinor)}</dd></div><div><dt>Paid</dt><dd className="num">{cash(f.paidMinor)}</dd></div></dl></div>}
      {f.lines.length > 0 && !departed && <p className="g-muted g-small">Something look wrong? Message us or speak to the front desk before you leave.</p>}</section>
    <Dialog open={leaving} onClose={() => setLeaving(false)} title={due && owed <= 0 ? 'Check out now?' : due ? 'There is still something to pay' : 'Check out now?'}>
      {due && owed <= 0 ? <><p>Your bill is settled. You can check out now.</p><div className="g-stack" style={{ gap: 8 }}><Button size="lg" block variant="primary" busy={out.isPending} onClick={checkOut}>Check out</Button><Button size="lg" block variant="quiet" onClick={() => setLeaving(false)}>Not yet</Button></div></>
        : due ? <><p><strong>{cash(owed)}</strong> is left on your bill.{early && " You're leaving early, so the nights you won't use have been taken off."} {online ? 'Pay it and you can check out from here.' : 'Pay at the front desk, then check out here or ask them to do it for you.'}</p><div className="g-stack" style={{ gap: 8 }}>{online && <Button size="lg" block variant="primary" busy={pay.isPending} onClick={startPay}>Pay {cash(owed)}</Button>}<Button size="lg" block variant={online ? 'quiet' : 'primary'} onClick={() => setLeaving(false)}>Close</Button></div></>
        : <>{early && <p>You're booked until {day(h.stay.checkOut)}, so this ends your stay early.</p>}<p>Do this when you've left the room and have everything with you. Your room will be given to housekeeping, and requests will close. Leave your key at the front desk.</p><div className="g-stack" style={{ gap: 8 }}><Button size="lg" block variant="primary" busy={out.isPending} onClick={checkOut}>Check out</Button><Button size="lg" block variant="quiet" onClick={() => setLeaving(false)}>Not yet</Button></div></>}
    </Dialog>
  </>;
}

const words = ['', 'Poor', 'Not great', 'Fine', 'Good', 'Excellent'];
function ReviewForm({ stayId, hotel }: { stayId: string; hotel: string }) {
  const key = `hotelos.reviewed.${stayId}`; const [done, setDone] = useState(() => { try { return localStorage.getItem(key) === '1'; } catch { return false; } });
  const [rating, setRating] = useState(0); const [comment, setComment] = useState(''); const [tried, setTried] = useState(false);
  const send = useSend(() => api<Review>('/guest/review', { body: { rating, comment: comment.trim() } }), ['guest']);
  const finish = () => { setDone(true); try { localStorage.setItem(key, '1'); } catch { /* private mode */ } };
  if (done) return <div role="status"><h2>Thank you for your review</h2><p className="g-muted">The team at {hotel} will read it.</p></div>;
  return (
    <form className="g-stack" onSubmit={(e) => { e.preventDefault(); setTried(true); if (!rating || !comment.trim()) return; send.mutate(undefined, { onSuccess: finish, onError: (x) => { if (x instanceof ApiError && x.status === 409) finish(); else toast.error(x); } }); }}>
      <h2>How was your stay?</h2>
      <fieldset className="g-rate"><legend className="sr-only">Rating</legend><div>{[1, 2, 3, 4, 5].map((n) => <label key={n} data-on={n <= rating || undefined}><input type="radio" className="sr-only" name="rating" value={n} checked={rating === n} onChange={() => { setRating(n); }} /><Star size={34} strokeWidth={1.5} aria-hidden="true" /><span className="sr-only">{n} out of 5, {words[n].toLowerCase()}</span></label>)}</div><span aria-hidden="true">{words[rating]}</span></fieldset>
      {tried && !rating && <p className="field__error" role="alert">Choose a rating from 1 to 5.</p>}
      <Field label="What should we know?" hint="Shared with the hotel's team." error={tried && !comment.trim() ? 'Write a few words about your stay.' : null}><textarea rows={4} maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
      <Button type="submit" size="lg" block variant="primary" busy={send.isPending}>Send review</Button>
    </form>
  );
}
