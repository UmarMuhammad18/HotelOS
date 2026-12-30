import { useEffect, useId, useMemo, useState } from 'react';
import { ConciergeBell, Search } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { api } from '../lib/api';
import { useApi, useSend, useSession } from '../lib/hooks';
import type { GuestSummary, Room, Task } from '../lib/types';
import { Button, Dialog, roomState, roomStateLabel } from '../ui';
import { TaskRow } from '../staff/bits';
import { startHere, useDebounced, useSheets } from '../staff/sheets';
import { navFor } from './nav';

interface Hit { id: string; label: string; detail: string; run: () => void }
interface Answer { reply: string; tasks: Task[]; links: { label: string; to: string }[] }

export function matchRooms(rooms: Room[], text: string) {
  const n = text.trim().toLowerCase().replace(/^room\s+/, '');
  return /^\d+$/.test(n) ? rooms.filter((r) => r.number.startsWith(n)).slice(0, 5) : [];
}

export function Command({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <Dialog open={open} onClose={onClose} title="Search or ask"><CommandBody onClose={onClose} /></Dialog>;
}
function CommandBody({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState('');
  const [at, setAt] = useState(0);
  const id = useId();
  const q = useDebounced(text.trim(), 200);
  const role = useSession()?.user.role ?? 'staff';
  const navigate = useNavigate();
  const { openRoom } = useSheets();
  const rooms = useApi<Room[]>('/rooms');
  const guests = useApi<GuestSummary[]>('/guests', { status: 'all', q }, q.length > 1 && !/^\d+$/.test(q));
  const ask = useSend((t: string) => api<Answer>('/assistant', { body: { text: t } }), ['tasks', 'overview', 'rooms']);

  const go = (to: string) => { onClose(); navigate(to); };
  const hits = useMemo<Hit[]>(() => {
    const t = text.trim().toLowerCase();
    const pages = navFor(role).filter((n) => !t || n.label.toLowerCase().startsWith(t) || (t.length > 2 && n.words?.includes(t)))
      .map((n) => ({ id: n.to, label: n.label, detail: 'Page', run: () => go(n.to) }));
    const found = matchRooms(rooms.data ?? [], t).map((r) => ({ id: r.id, label: `Room ${r.number}`, detail: r.guest ? `${roomStateLabel[roomState(r)]}, ${r.guest.name}` : roomStateLabel[roomState(r)], run: () => { onClose(); openRoom(r.id); } }));
    const people = t.length > 1 ? (guests.data ?? []).slice(0, 5).map((g) => ({ id: g.id, label: g.name, detail: g.stay?.roomNumber ? `Guest, room ${g.stay.roomNumber}` : 'Guest', run: () => go(`/app/guests/${g.id}`) })) : [];
    const asking = t ? [{ id: 'ask', label: `Ask HotelOS: ${text.trim()}`, detail: 'Answers a question or logs the job', run: () => ask.mutate(text.trim()) }] : [];
    return [...found, ...people, ...pages, ...asking];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, role, rooms.data, guests.data]);
  useEffect(() => setAt(0), [text]);
  const current = Math.min(at, Math.max(hits.length - 1, 0));

  return (
    <div className="cmd">
      <div className="search"><Search size={18} aria-hidden />
        <input className="input" ref={startHere} role="combobox" aria-expanded aria-controls={`${id}-l`} aria-autocomplete="list" aria-label="Search rooms, guests and pages, or ask in plain words"
          aria-activedescendant={hits[current] ? `${id}-${current}` : undefined} placeholder="Room 206, a guest, or “AC broken in 206”" value={text}
          onChange={(e) => { setText(e.target.value); ask.reset(); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setAt((current + 1) % Math.max(hits.length, 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setAt((current - 1 + hits.length) % Math.max(hits.length, 1)); }
            if (e.key === 'Enter' && !ask.isPending) { e.preventDefault(); hits[current]?.run(); }
          }} />
      </div>
      {(ask.data || ask.isPending || ask.error) && (
        <div className="cmd__answer" aria-live="polite">
          <ConciergeBell size={20} aria-hidden />
          <div className="stack stack--tight">
            <p>{ask.isPending ? 'Looking into it…' : ask.error ? ask.error.message : ask.data!.reply}</p>
            {ask.data && ask.data.tasks.length > 0 && <ul className="rows">{ask.data.tasks.map((t) => <TaskRow key={t.id} task={t} onOpen={onClose} />)}</ul>}
            {ask.data && ask.data.links.length > 0 && <div className="cluster">{ask.data.links.map((l) => <Link key={l.to + l.label} className="btn btn--secondary btn--sm" to={l.to} onClick={onClose}>{l.label}</Link>)}</div>}
            {ask.error && <div><Button size="sm" onClick={() => ask.mutate(text.trim())}>Ask again</Button></div>}
          </div>
        </div>
      )}
      <ul className="cmd__list" role="listbox" id={`${id}-l`} aria-label="Results">
        {hits.map((h, i) => <li key={h.id} id={`${id}-${i}`} role="option" aria-selected={i === current} onPointerMove={() => setAt(i)} onClick={h.run}><span>{h.label}</span><small>{h.detail}</small></li>)}
      </ul>
    </div>
  );
}
