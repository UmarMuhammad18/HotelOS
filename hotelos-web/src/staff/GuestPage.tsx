import { useState, type FormEvent } from 'react';
import { ChevronLeft, Plus, Trash2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError, api } from '../lib/api';
import { day, money } from '../lib/format';
import { useApi, useProperty, useSend, useSession } from '../lib/hooks';
import type { GuestDetail, Stay } from '../lib/types';
import { Button, ButtonLink, Dialog, Empty, ErrorState, Field, PageHead, Panel, Skeleton, Tag, toast } from '../ui';
import { TaskRow, typeLabel } from './bits';
import { CheckIn, CheckOut } from './CheckIn';
import { FolioPanel, useDesk } from './Folio';
import { tierLabel } from './Guests';
import { byUrgency, plural, today } from './logic';
import { NewTask } from './NewTask';
import { startHere, useSheets } from './sheets';
import { Suggestions } from './Today';

const stayLabel: Record<Stay['status'], string> = { booked: 'Booked', in_house: 'Staying now', departed: 'Departed', cancelled: 'Cancelled' };
const words = (k: string) => { const t = k.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
export const languageName = (code: string) => { try { return new Intl.DisplayNames(undefined, { type: 'language' }).of(code) ?? code; } catch { return code; } };

export default function GuestPage() {
  const { id } = useParams();
  const guest = useApi<GuestDetail>(`/guests/${id}`);
  const back = <Link className="back" to="/app/guests"><ChevronLeft size={18} aria-hidden />Guests</Link>;
  if (guest.isPending) return <>{back}<Skeleton height={140} count={3} /></>;
  if (!guest.data) return <>{back}{guest.error instanceof ApiError && guest.error.status === 404 ? <Empty title="This guest isn't here" action={<ButtonLink to="/app/guests?status=all">See all guests</ButtonLink>}>They may have stayed at another hotel in your group.</Empty> : <ErrorState error={guest.error} retry={() => guest.refetch()} />}</>;
  return <>{back}<Profile key={guest.data.id} g={guest.data} /></>;
}

function Profile({ g }: { g: GuestDetail }) {
  const admin = useSession()?.user.role === 'admin';
  const desk = useDesk();
  const property = useProperty();
  const { openRoom } = useSheets();
  const [panel, setPanel] = useState<'in' | 'out' | 'task' | 'erase' | null>(null);
  const close = () => setPanel(null);
  const s = g.stay;
  const live = s?.status === 'in_house';
  const save = useSend((body: Partial<Pick<GuestDetail, 'vip' | 'preferences' | 'notes' | 'accessibility'>>) => api<GuestDetail>(`/guests/${g.id}`, { method: 'PATCH', body }), ['guests', 'rooms', 'overview', 'inbox']);
  const tasks = [...g.tasks].sort((a, b) => Number(a.status === 'done' || a.status === 'cancelled') - Number(b.status === 'done' || b.status === 'cancelled') || byUrgency(a, b));
  return (
    <>
      <PageHead title={g.name} sub={<>{s ? `${stayLabel[s.status]}. ${day(s.checkIn)} to ${day(s.checkOut)}, ${typeLabel[s.roomType].toLowerCase()} room, ${plural(s.adults, 'adult')}, booking ${s.bookingRef}.` : 'No stay on record.'}</>}>
        {live && s.roomId && <Button onClick={() => openRoom(s.roomId!)}>Room {s.roomNumber}</Button>}
        {s && (live || s.status === 'booked') && <ButtonLink to={`/app/inbox/${s.id}`}>Message</ButtonLink>}
        <Button onClick={() => setPanel('task')}>New task</Button>
        {s?.status === 'booked' && s.checkIn <= today(property?.timezone) && <Button variant="primary" onClick={() => setPanel('in')}>Check in</Button>}
        {live && <Button variant="primary" onClick={() => setPanel('out')}>Check out</Button>}
      </PageHead>
      {g.accessibility && <p className="callout callout--info"><b>Accessibility:</b> {g.accessibility}</p>}
      <div className="profile">
        <div className="stack stack--wide">
          <Panel title="At a glance">
            <dl className="facts">
              <div><dt>Loyalty</dt><dd>{tierLabel[g.loyaltyTier]}</dd></div><div><dt>Stays with us</dt><dd>{g.stayCount}</dd></div><div><dt>Language</dt><dd>{languageName(g.language)}</dd></div>
              {s && desk && (live || s.status === 'booked') && <div><dt>Balance</dt><dd>{money(s.balanceMinor, property?.currency)}</dd></div>}
              <div className="facts__wide"><dt>Email</dt><dd>{g.email ? <a href={`mailto:${g.email}`}>{g.email}</a> : 'Not given'}</dd></div><div><dt>Phone</dt><dd>{g.phone ? <a href={`tel:${g.phone}`}>{g.phone}</a> : 'Not given'}</dd></div>
            </dl>
            <label className="check"><input type="checkbox" checked={g.vip} disabled={save.isPending} onChange={(e) => save.mutate({ vip: e.target.checked }, { onError: toast.error })} /><span><b>VIP</b><small>Marked wherever this guest appears</small></span></label>
          </Panel>
          <Preferences value={g.preferences} busy={save.isPending} onSave={(preferences) => save.mutateAsync({ preferences })} />
          <TextPanel title="Accessibility needs" value={g.accessibility ?? ''} none="None recorded. Ask before arrival if you are unsure." hint="Only record what the guest has told you and agreed to share." busy={save.isPending} onSave={(t) => save.mutateAsync({ accessibility: t || null })} />
          <TextPanel title="Notes for the team" value={g.notes} none="No notes yet." hint="Guests can ask to see what you write here." busy={save.isPending} onSave={(t) => save.mutateAsync({ notes: t })} />
          {desk && s && s.status !== 'cancelled' && <FolioPanel key={s.id} stay={s} />}
        </div>
        <div className="stack stack--wide">
          <Panel title="Tasks">{tasks.length === 0 ? <p className="muted">Nothing has been asked for.</p> : <ul className="rows">{tasks.slice(0, 12).map((t) => <TaskRow key={t.id} task={t} />)}</ul>}</Panel>
          {g.suggestions.some((x) => x.status === 'pending') && <Suggestions items={g.suggestions} title={`Suggested for ${g.name.split(' ')[0]}`} />}
          <Panel title="Stays">{g.stays.length === 0 ? <p className="muted">No stays on record.</p> : <ul className="rows">{g.stays.map((x) => <li key={x.id} className="row"><span className="row__key" data-none={!x.roomNumber || undefined}>{x.roomNumber ?? '–'}</span><span className="row__main"><b>{day(x.checkIn)} to {day(x.checkOut)}</b><span className="row__meta"><span>{typeLabel[x.roomType]}</span><span>{plural(x.nights, 'night')}</span><span>{x.bookingRef}</span></span></span><Tag tone={x.status === 'in_house' ? 'ok' : 'idle'}>{stayLabel[x.status]}</Tag></li>)}</ul>}</Panel>
          {admin && <PersonalData g={g} onErase={() => setPanel('erase')} />}
        </div>
      </div>
      {s && <CheckIn open={panel === 'in'} onClose={close} stay={s} name={g.name} />}
      {s && <CheckOut open={panel === 'out'} onClose={close} stay={s} name={g.name} />}
      <NewTask open={panel === 'task'} onClose={close} seed={{ guestId: g.id, guestName: g.name, roomId: live ? s?.roomId : null }} />
      <Dialog open={panel === 'erase'} onClose={close} title="Erase personal data"><Erase g={g} onClose={close} /></Dialog>
    </>
  );
}

function TextPanel({ title, value, none, hint, busy, onSave }: { title: string; value: string; none: string; hint: string; busy: boolean; onSave: (t: string) => Promise<unknown> }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => { e.preventDefault(); try { await onSave(draft!.trim()); setDraft(null); toast('Saved'); } catch (x) { setError((x as Error).message); } };
  return <Panel title={title} action={draft === null && <Button size="sm" variant="quiet" aria-label={`Edit ${title.toLowerCase()}`} onClick={() => { setError(null); setDraft(value); }}>Edit</Button>}>
    {draft === null ? <p className={value ? 'prose' : 'muted'}>{value || none}</p>
      : <form className="stack" onSubmit={submit}><Field label={title} hint={hint} error={error}><textarea ref={startHere} value={draft} onChange={(e) => setDraft(e.target.value)} /></Field><div className="cluster"><Button type="submit" size="sm" variant="primary" busy={busy}>Save</Button><Button size="sm" onClick={() => setDraft(null)}>Cancel</Button></div></form>}
  </Panel>;
}

function Preferences({ value, busy, onSave }: { value: Record<string, string>; busy: boolean; onSave: (v: Record<string, string>) => Promise<unknown> }) {
  const [rows, setRows] = useState<{ key: string; label: string; value: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const entries = Object.entries(value);
  const edit = (i: number, p: Partial<{ label: string; value: string }>) => setRows((r) => r!.map((x, n) => (n === i ? { ...x, ...p } : x)));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next = Object.fromEntries(rows!.filter((r) => r.label.trim() && r.value.trim()).map((r) => [r.key || r.label.trim(), r.value.trim()]));
    try { await onSave(next); setRows(null); toast('Preferences saved'); } catch (x) { setError((x as Error).message); }
  };
  return <Panel title="Preferences" action={!rows && <Button size="sm" variant="quiet" aria-label="Edit preferences" onClick={() => { setError(null); setRows([...entries.map(([key, v]) => ({ key, label: words(key), value: String(v) })), ...(entries.length ? [] : [{ key: '', label: '', value: '' }])]); }}>Edit</Button>}>
    {!rows ? (entries.length === 0 ? <p className="muted">Nothing recorded yet. Add what makes this guest comfortable.</p> : <dl className="facts">{entries.map(([k, v]) => <div key={k}><dt>{words(k)}</dt><dd>{String(v)}</dd></div>)}</dl>)
      : <form className="stack" onSubmit={submit}>
        {rows.map((r, i) => <div className="prefrow" key={i}>
          <input className="input" aria-label={`Preference ${i + 1}`} placeholder="Pillow" value={r.label} readOnly={!!r.key} onChange={(e) => edit(i, { label: e.target.value })} />
          <input className="input" aria-label={`${r.label || 'Preference'} detail`} placeholder="Firm" value={r.value} onChange={(e) => edit(i, { value: e.target.value })} />
          <Button icon variant="quiet" aria-label={`Remove ${r.label || 'this row'}`} onClick={() => setRows(rows.filter((_, n) => n !== i))}><Trash2 size={18} /></Button></div>)}
        {error && <p className="field__error" role="alert">{error}</p>}
        <div className="cluster"><Button type="submit" size="sm" variant="primary" busy={busy}>Save</Button><Button size="sm" onClick={() => setRows([...rows, { key: '', label: '', value: '' }])}><Plus size={16} aria-hidden />Add another</Button><Button size="sm" variant="quiet" onClick={() => setRows(null)}>Cancel</Button></div>
      </form>}
  </Panel>;
}

function PersonalData({ g, onErase }: { g: GuestDetail; onErase: () => void }) {
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const url = URL.createObjectURL(new Blob([JSON.stringify(await api(`/guests/${g.id}/export`), null, 2)], { type: 'application/json' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: `guest-data-${g.id}.json` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('Guest data downloaded');
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  return <Panel title="Personal data"><div className="stack"><p className="muted">For when a guest asks for a copy of what you hold, or asks you to delete it.</p><div className="cluster"><Button busy={busy} onClick={download}>Download a copy</Button><Button onClick={onErase}>Erase personal data</Button></div></div></Panel>;
}
function Erase({ g, onClose }: { g: GuestDetail; onClose: () => void }) {
  const [typed, setTyped] = useState('');
  const navigate = useNavigate();
  const erase = useSend(() => api(`/guests/${g.id}/personal-data`, { method: 'DELETE' }), ['guests', 'rooms', 'overview', 'inbox', 'tasks']);
  const same = typed.trim().toLowerCase() === g.name.trim().toLowerCase();
  return <form className="stack" onSubmit={(e) => { e.preventDefault(); if (same) erase.mutate(undefined, { onSuccess: () => { onClose(); navigate('/app/guests', { replace: true }); toast('Personal data erased'); } }); }}>
    <p>This removes the name, contact details, preferences, notes and messages for {g.name}. Stays and bills are kept without a name so your figures stay right.</p>
    <p><b>You cannot undo this.</b></p>
    {g.stay?.status === 'in_house' && <p className="callout callout--bad">This guest is staying now. Wait until they check out if you can.</p>}
    <Field label={`Type ${g.name} to confirm`} error={erase.error?.message}><input autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} /></Field>
    <div className="dialog__foot"><Button onClick={onClose}>Keep data</Button><Button type="submit" variant="danger" disabled={!same} busy={erase.isPending}>Erase personal data</Button></div>
  </form>;
}
