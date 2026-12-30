import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Button, ButtonLink, Field, Skeleton, toast } from '../ui';
import { api } from '../lib/api';
import { useApi, useSend } from '../lib/hooks';
import { ago, day, time } from '../lib/format';
import type { GuestHome, Task } from '../lib/types';
import { KINDS, canUseStay, isActive, localDate, progress, telHref, type Kind } from './logic';
import { LoadError, Title, useStay } from './shared';

export default function Requests() {
  const [sp, setSp] = useSearchParams(); const stay = useStay(); const h = stay.data; const q = useApi<Task[]>('/guest/requests');
  const kind = KINDS.find((k) => k.kind === sp.get('kind'));
  if (stay.isPending) return <Skeleton height={64} count={6} />;
  if (!h) return <LoadError error={stay.error} retry={() => stay.refetch()} />;
  const open = canUseStay(h);
  if (kind && open) return <RequestForm key={kind.kind} kind={kind} h={h} onClose={() => setSp({}, { replace: true })} />;
  const list = [...(q.data ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)); const active = list.filter(isActive); const past = list.filter((t) => !isActive(t));
  return <>
    <Title sub={open ? 'Choose one and we will get straight on it.' : undefined}>Requests</Title>
    {active.length > 0 && <section aria-labelledby="now"><h2 id="now">In progress</h2><div className="g-stack" aria-live="polite">{active.map((t) => <Progress key={t.id} t={t} tz={h.property.timezone} />)}</div></section>}
    {q.isError && !q.data && <LoadError error={q.error} retry={() => q.refetch()} />}
    {open ? <section aria-labelledby="new"><h2 id="new">{active.length ? 'Ask for something else' : 'What do you need?'}</h2>
      <ul className="g-list">{KINDS.map((k) => <li key={k.kind}><button type="button" onClick={() => setSp({ kind: k.kind })}><strong>{k.label}</strong><span>{k.hint}</span></button></li>)}</ul></section>
      : <div className="g-card g-stack"><p>{h.stay.status === 'booked' ? "Room requests open once you've checked in. Until then, send us a message and we'll help." : 'Your stay has ended, so room requests are closed. You can still send us a message.'}</p><ButtonLink to="/stay/messages" variant="primary" size="lg">Message us</ButtonLink></div>}
    {past.length > 0 && <section aria-labelledby="past"><h2 id="past">Earlier</h2><ul className="g-list g-list--plain">{past.map((t) => <li key={t.id}><div><strong>{t.title}</strong><span>{progress(t).label}, {ago(t.completedAt ?? t.createdAt)}</span></div></li>)}</ul></section>}
  </>;
}

function Progress({ t, tz }: { t: Task; tz: string }) {
  const p = progress(t); const steps = ['Received', 'Someone has it', 'Under way', 'Done'];
  return (
    <article className="g-card g-progress"><h3>{t.title}</h3>{t.description && t.description !== t.title && <p className="g-muted">{t.description}</p>}
      <ol aria-label="Progress">{steps.map((s, i) => <li key={s} data-on={i <= p.step || undefined} aria-current={i === p.step ? 'step' : undefined}>{s}</li>)}</ol>
      <p>{p.detail} <span className="g-muted">{t.dueAt && Date.parse(t.dueAt) > Date.now() ? `Aiming for ${time(t.dueAt, tz)}${localDate(tz, new Date(t.dueAt)) !== localDate(tz) ? `, ${day(t.dueAt, tz)}` : ''}.` : `Asked ${ago(t.createdAt)}.`}</span></p></article>
  );
}

function RequestForm({ kind, h, onClose }: { kind: Kind; h: GuestHome; onClose: () => void }) {
  const [details, setDetails] = useState(''); const [when, setWhen] = useState<'now' | 'later'>(kind.needsTime ? 'later' : 'now'); const [at, setAt] = useState(''); const [tried, setTried] = useState(false);
  const head = useRef<HTMLHeadingElement>(null); useEffect(() => { head.current?.focus(); window.scrollTo(0, 0); }, []);
  const send = useSend(() => api<Task>('/guest/requests', { body: { kind: kind.kind, ...(details.trim() ? { details: details.trim() } : {}), ...(when === 'later' && at ? { preferredTime: at } : {}) } }), ['guest']);
  const noDetails = !!kind.needsDetails && !details.trim(); const noTime = when === 'later' && !at;
  const submit = () => { setTried(true); if (noDetails || noTime) return; send.mutate(undefined, { onSuccess: () => { toast("Sent. We'll keep you posted here."); onClose(); }, onError: toast.error }); };
  return (
    <form className="g-form" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <header className="g-title"><h1 ref={head} tabIndex={-1}>{kind.label}</h1>{h.stay.roomNumber && <p>For room {h.stay.roomNumber}</p>}</header>
      {kind.kind === 'late_checkout' && <p className="g-note">The front desk will confirm whether your room is free, and any charge, before anything is added to your bill.</p>}
      <Field label={kind.ask} hint={kind.needsDetails ? undefined : 'Optional'} error={tried && noDetails ? 'Add a few words so we can help.' : null}><textarea rows={4} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} /></Field>
      {!kind.needsTime && <fieldset className="g-when"><legend>When?</legend>{([['now', 'As soon as you can'], ['later', 'At a set time']] as const).map(([v, l]) => <label key={v}><input type="radio" name="when" checked={when === v} onChange={() => setWhen(v)} />{l}</label>)}</fieldset>}
      {when === 'later' && <Field label={kind.timeLabel ?? 'Time'} error={tried && noTime ? 'Choose a time.' : null}><input type="time" value={at} onChange={(e) => setAt(e.target.value)} /></Field>}
      {kind.kind === 'maintenance' && <p className="g-note">Smell gas or smoke, or see sparks? Leave the room and call the front desk{h.property.phone && <> on <a href={telHref(h.property.phone)}>{h.property.phone}</a></>}.</p>}
      <div className="g-stack" style={{ gap: 8 }}><Button type="submit" variant="primary" size="lg" block busy={send.isPending}>Send request</Button><Button size="lg" variant="quiet" block onClick={onClose}>Choose something else</Button></div>
    </form>
  );
}
