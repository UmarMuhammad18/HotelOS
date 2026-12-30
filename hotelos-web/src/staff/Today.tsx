import { useState } from 'react';
import { Link } from 'react-router';
import { ApiError, api } from '../lib/api';
import { departmentLabel } from '../lib/format';
import { useApi, useProperty, useSend, useSession } from '../lib/hooks';
import type { GuestSummary, Overview, Room, Suggestion, Task } from '../lib/types';
import { Button, ButtonLink, Empty, ErrorState, PageHead, Panel, Rack, roomStateLabel, Skeleton, Tag, toast, type RoomState } from '../ui';
import { GuestName, rackCols, TaskRow, typeLabel } from './bits';
import { CheckIn } from './CheckIn';
import { countStates, plural, today } from './logic';
import { NewTask } from './NewTask';
import { useSheets } from './sheets';

const greeting = (tz?: string) => {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: tz }).format(new Date()));
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};

export default function Today() {
  const user = useSession()!.user;
  const property = useProperty();
  const overview = useApi<Overview>('/overview');
  const rooms = useApi<Room[]>('/rooms');
  const [adding, setAdding] = useState(false);
  const o = overview.data;
  const date = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: property?.timezone });

  return (
    <>
      <PageHead title={`${greeting(property?.timezone)}, ${user.name.split(' ')[0]}`} sub={o ? `${date}. ${summary(o)}` : date}>
        <Button variant="primary" onClick={() => setAdding(true)}>New task</Button>
      </PageHead>
      <div className="today">
        <div className="today__col">
        <div className="today__rack">{rooms.isPending ? <Skeleton height={360} /> : rooms.error ? <Panel><ErrorState error={rooms.error} retry={() => rooms.refetch()} /></Panel> : <KeyBoard rooms={rooms.data} />}</div>
        <div className="today__arrivals"><Panel title="Next arrivals" action={<ButtonLink to="/app/guests?status=arriving" size="sm" variant="quiet">All arrivals</ButtonLink>}>
          {overview.isPending ? <Skeleton height={52} count={3} /> : !o ? <p className="muted">Arrivals appear here once the page loads.</p>
            : o.nextArrivals.length === 0 ? <p className="muted">Everyone expected today has arrived.</p>
              : <ul className="rows">{o.nextArrivals.map((g) => <Arrival key={g.id} guest={g} rooms={rooms.data} />)}</ul>}
        </Panel></div>
        </div>
        <div className="today__col">
        <div className="today__side">
          <Panel title="Needs attention" action={<ButtonLink to="/app/tasks" size="sm" variant="quiet">All tasks</ButtonLink>}>
            {overview.isPending ? <Skeleton height={52} count={3} /> : overview.error ? <ErrorState error={overview.error} retry={() => overview.refetch()} />
              : o!.needsAttention.length === 0 ? <p className="muted">Nothing is late or urgent right now.</p>
                : <ul className="rows">{o!.needsAttention.slice(0, 6).map((t) => <TaskRow key={t.id} task={t} />)}</ul>}
          </Panel>
          {o && <Panel title="Comings and goings">
            <Tally label="Checked in" done={o.arrivals.checkedIn} total={o.arrivals.expected} none="No arrivals today" to="/app/guests?status=arriving" />
            <Tally label="Checked out" done={o.departures.checkedOut} total={o.departures.expected} none="No departures today" to="/app/guests?status=in_house" />
          </Panel>}
        </div>
        <div className="today__suggest"><Suggestions /></div>
        </div>
      </div>
      <NewTask open={adding} onClose={() => setAdding(false)} />
    </>
  );
}

export function summary(o: Overview) {
  const left = o.arrivals.expected - o.arrivals.checkedIn;
  return [`${o.occupancy.occupied} of ${o.occupancy.total} rooms are occupied`, `${plural(o.rooms.ready, 'room is', 'rooms are')} ready`, left > 0 ? `${plural(left, 'guest is', 'guests are')} still to arrive` : null].filter(Boolean).join(', ') + '.';
}

function KeyBoard({ rooms }: { rooms: Room[] }) {
  const { openRoom } = useSheets();
  const [only, setOnly] = useState<RoomState | null>(null);
  const counts = countStates(rooms);
  if (rooms.length === 0) return <Panel><Empty title="No rooms yet">An administrator can import rooms in Settings.</Empty></Panel>;
  return (
    <section className="keyboard" aria-label="Rooms" data-only={only ?? undefined} style={rackCols(rooms)}>
      <div className="keyboard__head"><h2>Key rack</h2><ButtonLink to="/app/rooms?view=list&todo=1" size="sm" variant="quiet">Cleaning list</ButtonLink></div>
      <Rack rooms={rooms} onSelect={openRoom} keySize={56} />
      <div className="keyboard__legend" role="group" aria-label="Pick out rooms by state">{(Object.keys(roomStateLabel) as RoomState[]).map((s) =>
        <button key={s} type="button" aria-pressed={only === s} onClick={() => setOnly(only === s ? null : s)}><i data-state={s} aria-hidden />{roomStateLabel[s]} <b>{counts[s]}</b></button>)}</div>
    </section>
  );
}

function Tally({ label, done, total, none, to }: { label: string; done: number; total: number; none: string; to: string }) {
  return <Link className="tally" to={to}><span>{total ? label : none}</span>{total > 0 && <b className="num">{done} of {total}</b>}
    {total > 0 && <span className="tally__bar" aria-hidden><i style={{ width: `${Math.min(100, (done / total) * 100)}%` }} /></span>}</Link>;
}

function Arrival({ guest, rooms }: { guest: GuestSummary; rooms?: Room[] }) {
  const tz = useProperty()?.timezone;
  const [open, setOpen] = useState(false);
  const stay = guest.stay;
  const room = rooms?.find((r) => r.id === stay?.roomId);
  const ready = room && !room.occupied && !room.outOfOrder && (room.housekeeping === 'clean' || room.housekeeping === 'inspected');
  return (
    <li className="row">
      <span className="row__key" data-none={!stay?.roomNumber || undefined}>{stay?.roomNumber ?? '–'}</span>
      <Link className="row__main" to={`/app/guests/${guest.id}`}>
        <b><GuestName guest={guest} /></b>
        <span className="row__meta">{stay && <span>{typeLabel[stay.roomType]}, {plural(stay.nights, 'night')}</span>}{guest.stayCount > 1 && <span>{plural(guest.stayCount, 'stay')} with us</span>}{room && !ready && <span className="due" data-late>Room not ready</span>}</span>
        {guest.vip && <VipNote id={guest.id} />}
      </Link>
      {stay?.status === 'booked' && stay.checkIn <= today(tz) && <><Button size="sm" onClick={() => setOpen(true)}>Check in</Button><CheckIn open={open} onClose={() => setOpen(false)} stay={stay} name={guest.name} /></>}
    </li>
  );
}
/** What the team should know before a VIP walks in. */
function VipNote({ id }: { id: string }) {
  const g = useApi<{ notes: string; accessibility: string | null }>(`/guests/${id}`);
  const text = [g.data?.accessibility, g.data?.notes].filter(Boolean).join('. ');
  return text ? <span className="row__note">{text}</span> : null;
}

export function Suggestions({ items, title = 'Suggested by HotelOS' }: { items?: Suggestion[]; title?: string }) {
  const list = useApi<Suggestion[]>('/suggestions', { status: 'pending' }, !items);
  const { openTask } = useSheets();
  const act = useSend(({ id, verb }: { id: string; verb: 'accept' | 'dismiss' }) => api<{ suggestion: Suggestion; task?: Task }>(`/suggestions/${id}/${verb}`, { method: 'POST' }), ['suggestions', 'overview', 'tasks', 'guests']);
  const [all, setAll] = useState(false);
  const pending = (items ?? list.data ?? []).filter((s) => s.status === 'pending');
  const shown = all || pending.length <= 5 ? pending : pending.slice(0, 4);
  const run = (id: string, verb: 'accept' | 'dismiss') => act.mutate({ id, verb }, {
    onSuccess: (r) => (r.task ? toast('Task created', { label: 'Open', run: () => openTask(r.task!.id) }) : toast('Suggestion dismissed')),
    onError: (e) => toast.error(e instanceof ApiError && e.status === 409 ? 'Someone has already dealt with this one.' : e),
  });
  return (
    <Panel title={title}>
      {!items && list.isPending ? <Skeleton height={72} count={2} /> : !items && list.error ? <ErrorState error={list.error} retry={() => list.refetch()} />
        : shown.length === 0 ? <p className="muted">No suggestions waiting. New ones appear when a pattern is worth acting on.</p>
          : <><ul className="rows">{shown.map((s) => {
            const busy = act.isPending && act.variables?.id === s.id;
            return <li key={s.id} className="suggest">
              <div><b>{s.title}</b><p>{s.reason}</p><p className="row__meta"><span>{departmentLabel[s.department]}</span>{s.guestName && <span>{s.guestName}</span>}{s.roomNumber && <Tag>Room {s.roomNumber}</Tag>}</p></div>
              <div className="cluster"><Button size="sm" busy={busy} onClick={() => run(s.id, 'accept')}>Create task</Button><Button size="sm" variant="quiet" disabled={busy} onClick={() => run(s.id, 'dismiss')}>Dismiss</Button></div>
            </li>;
          })}</ul>{shown.length < pending.length && <div className="more-row"><Button size="sm" onClick={() => setAll(true)}>Show all {pending.length}</Button></div>}</>}
    </Panel>
  );
}
