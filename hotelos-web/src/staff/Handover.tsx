import { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { applyTheme } from '../app/theme';
import { api } from '../lib/api';
import { day, time } from '../lib/format';
import { useApi, useProperty, useSend, useSession } from '../lib/hooks';
import type { Handover as Note } from '../lib/types';
import { Button, Dialog, Empty, ErrorState, Field, PageHead, Panel, Skeleton, Tag, toast } from '../ui';
import { TaskRow } from './bits';
import { byUrgency, plural, today } from './logic';
import { startHere, useFilters } from './sheets';

const shiftLabel = { morning: 'Morning shift', afternoon: 'Afternoon shift', night: 'Night shift' };

export default function Handover() {
  const list = useApi<Note[]>('/handover');
  const { get, put } = useFilters();
  const tz = useProperty()?.timezone;
  const [writing, setWriting] = useState(false);
  // Paper is always light, whatever the screen is set to.
  useEffect(() => {
    const before = () => { document.documentElement.dataset.theme = 'light'; };
    const after = () => applyTheme();
    window.addEventListener('beforeprint', before); window.addEventListener('afterprint', after);
    return () => { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after); };
  }, []);
  const all = list.data ?? [];
  const h = all.find((x) => x.id === get('id')) ?? all[0];
  const when = (iso: string) => `${today(tz, new Date(iso)) === today(tz) ? 'Today' : day(iso, tz)} at ${time(iso, tz)}`;
  return (
    <>
      <PageHead title="Handover" sub="What the next shift needs to know.">
        {h && <Button onClick={() => window.print()}><Printer size={18} aria-hidden />Print</Button>}
        <Button variant="primary" onClick={() => setWriting(true)}>Write handover</Button>
      </PageHead>
      {list.isPending ? <Skeleton height={160} count={2} /> : list.error ? <ErrorState error={list.error} retry={() => list.refetch()} />
        : !h ? <Empty title="No handovers yet" action={<Button variant="primary" onClick={() => setWriting(true)}>Write handover</Button>}>At the end of a shift, HotelOS writes up what is open, who is arriving and what to watch. Add your own note and pass it on.</Empty>
          : <div className="handover">
            <Sheet key={h.id} h={h} when={when} latest={h.id === all[0].id} />
            <nav className="handover__past" aria-label="Earlier handovers"><h2>History</h2><ul>{all.map((x) => <li key={x.id}><button type="button" aria-current={x.id === h.id || undefined} onClick={() => { put({ id: x.id }); window.scrollTo({ top: 0 }); }}><b>{shiftLabel[x.shift]}</b><small>{when(x.createdAt)}, {x.createdBy}</small><small>{x.acknowledgedBy.length ? `Read by ${plural(x.acknowledgedBy.length, 'person', 'people')}` : 'Not read yet'}</small></button></li>)}</ul></nav>
          </div>}
      <Dialog open={writing} onClose={() => setWriting(false)} title="Write handover"><Write onClose={() => setWriting(false)} onDone={() => put({ id: '' })} /></Dialog>
    </>
  );
}

function Sheet({ h, when, latest }: { h: Note; when: (iso: string) => string; latest: boolean }) {
  const me = useSession()!.user;
  const hotel = useProperty()?.name;
  const read = useSend(() => api<Note>(`/handover/${h.id}/acknowledge`, { method: 'POST' }), ['handover']);
  const mine = h.acknowledgedBy.some((a) => a.name === me.name);
  return (
    <article className="handover__sheet">
      <header><h2>{shiftLabel[h.shift]}{latest && <Tag tone="ok">Latest</Tag>}</h2><p className="muted">{hotel}. {when(h.createdAt)}, by {h.createdBy}.</p></header>
      <div className="handover__story">{h.narrative.split(/\n+/).filter(Boolean).map((p, i) => <p key={i}>{p}</p>)}</div>
      {h.note && <blockquote className="handover__note"><p>{h.note}</p><footer>Note from {h.createdBy}</footer></blockquote>}
      <div className="handover__ack">
        {mine ? <p className="handover__mine"><b>You have read this.</b></p> : <Button variant="primary" busy={read.isPending} onClick={() => read.mutate(undefined, { onSuccess: () => toast('Marked as read'), onError: toast.error })}>I have read this</Button>}
        {h.acknowledgedBy.length > 0 && <p className="muted small">Read by {h.acknowledgedBy.map((a) => `${a.name} (${when(a.at)})`).join(', ')}</p>}
      </div>
      {h.flags.length > 0 && <Panel title="Watch"><ul className="rows">{h.flags.map((f, i) => <li key={i} className="row"><span className="row__key" data-none={!f.roomNumber || undefined}>{f.roomNumber ?? '–'}</span><span className="row__main">{f.text}</span></li>)}</ul></Panel>}
      <Panel title={`Open tasks (${h.openTasks.length})`}>{h.openTasks.length === 0 ? <p className="muted">Nothing was left open.</p> : <ul className="rows">{[...h.openTasks].sort(byUrgency).map((t) => <TaskRow key={t.id} task={t} />)}</ul>}</Panel>
      <Panel title={`Arrivals (${h.arrivals.length})`}>{h.arrivals.length === 0 ? <p className="muted">No arrivals expected.</p> : <ul className="rows">{h.arrivals.map((a, i) => <li key={i} className="row"><span className="row__key" data-none={!a.roomNumber || undefined}>{a.roomNumber ?? '–'}</span><span className="row__main"><b>{a.guestName}{a.vip && <Tag tone="brand">VIP</Tag>}</b>{a.note && <span className="row__note">{a.note}</span>}</span></li>)}</ul>}</Panel>
    </article>
  );
}

function Write({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('');
  const send = useSend((n: string) => api<Note>('/handover', { body: n ? { note: n } : {} }), ['handover']);
  return <form className="stack" onSubmit={(e) => { e.preventDefault(); send.mutate(note.trim(), { onSuccess: () => { onClose(); onDone(); toast('Handover ready for the next shift'); } }); }}>
    <p>HotelOS writes the handover from what is open right now: tasks, arrivals and rooms to watch.</p>
    <Field label="Your note (optional)" hint="Anything the records would not show." error={send.error?.message}><textarea ref={startHere} value={note} onChange={(e) => setNote(e.target.value)} placeholder="The lift engineer is due at 7. Let them in by the service door." /></Field>
    <div className="dialog__foot"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" busy={send.isPending}>Create handover</Button></div>
  </form>;
}
