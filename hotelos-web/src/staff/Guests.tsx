import { Search } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { day } from '../lib/format';
import { useApi, useProperty } from '../lib/hooks';
import type { GuestSummary } from '../lib/types';
import { Button, Empty, ErrorState, PageHead, Panel, Segmented, Skeleton, Tag } from '../ui';
import { GuestName, typeLabel } from './bits';
import { CheckIn, CheckOut } from './CheckIn';
import { plural, today } from './logic';
import { useDebounced, useFilters, useLast } from './sheets';

const tabs = [{ value: 'in_house', label: 'In house' }, { value: 'arriving', label: 'Arriving' }, { value: 'departed', label: 'Departed' }, { value: 'all', label: 'Everyone' }];
const none: Record<string, [string, string]> = {
  in_house: ['No one is staying', 'Guests appear here once they are checked in.'], arriving: ['No arrivals to come', 'New bookings appear here.'],
  departed: ['No past stays', 'Guests appear here after they check out.'], all: ['No guests yet', 'Bookings from your reservation system appear here.'],
};
const counted: Record<string, string> = { in_house: 'staying', arriving: 'to come', departed: 'departed', all: 'in all' };
export const tierLabel = { none: 'No tier', silver: 'Silver', gold: 'Gold', platinum: 'Platinum' };

export default function Guests() {
  const { get, put } = useFilters();
  const status = tabs.some((t) => t.value === get('status')) ? get('status') : 'in_house';
  const q = useDebounced(get('q').trim());
  const list = useApi<GuestSummary[]>('/guests', { status, q });
  const last = useLast(list.data);
  const [action, setAction] = useState<{ kind: 'in' | 'out'; guest: GuestSummary } | null>(null);
  const shown = list.data ?? (list.isPending ? last : undefined);
  return (
    <>
      <PageHead title="Guests" sub={shown ? `${plural(shown.length, 'guest')} ${counted[status]}.` : 'Who is here, who is coming, who has left.'} />
      <div className="filters">
        <Segmented label="Show" value={status} options={tabs} onChange={(v) => put({ status: v })} />
        <div className="search"><Search size={18} aria-hidden /><input className="input" type="search" aria-label="Search guests" placeholder="Name, room or booking" value={get('q')} onChange={(e) => put({ q: e.target.value })} /></div>
      </div>
      {list.error ? <ErrorState error={list.error} retry={() => list.refetch()} /> : !shown ? <Skeleton height={60} count={8} />
        : shown.length === 0 ? (q ? <Empty title={`No match for “${q}”`} action={status !== 'all' && <Button onClick={() => put({ status: 'all' })}>Search everyone</Button>}>Check the spelling, or look through every guest.</Empty> : <Empty title={none[status][0]}>{none[status][1]}</Empty>)
          : <Panel className="flush"><ul className="guestlist" aria-busy={list.isPending || undefined}>{shown.map((g) => <GuestRow key={g.id} guest={g} onAct={(kind) => setAction({ kind, guest: g })} />)}</ul></Panel>}
      {action?.guest.stay && action.kind === 'in' && <CheckIn open onClose={() => setAction(null)} stay={action.guest.stay} name={action.guest.name} />}
      {action?.guest.stay && action.kind === 'out' && <CheckOut open onClose={() => setAction(null)} stay={action.guest.stay} name={action.guest.name} />}
    </>
  );
}
function GuestRow({ guest: g, onAct }: { guest: GuestSummary; onAct: (k: 'in' | 'out') => void }) {
  const now = today(useProperty()?.timezone);
  const s = g.stay;
  const leaving = s?.status === 'in_house' && s.checkOut <= now;
  return (
    <li>
      <span className="row__key" data-none={!s?.roomNumber || undefined}>{s?.roomNumber ?? '–'}</span>
      <Link to={`/app/guests/${g.id}`} className="guestlist__name"><b><GuestName guest={g} /></b><small>{[g.loyaltyTier !== 'none' && `${tierLabel[g.loyaltyTier]} member`, g.stayCount > 1 ? plural(g.stayCount, 'stay') : g.loyaltyTier === 'none' ? 'First stay' : 'first stay'].filter(Boolean).join(', ')}</small></Link>
      <span className="guestlist__dates">{s ? <>{day(s.checkIn)} to {day(s.checkOut)}<small>{typeLabel[s.roomType]}, booking <span className="nowrap">{s.bookingRef}</span></small></> : <small>No stay on record</small>}</span>
      <span className="cluster guestlist__tags">{g.openTasks > 0 && <Tag>{plural(g.openTasks, 'open task')}</Tag>}{leaving && <Tag tone="warn">Leaving today</Tag>}</span>
      <span className="guestlist__act">{s?.status === 'booked' && s.checkIn <= now && <Button size="sm" variant="primary" onClick={() => onAct('in')}>Check in</Button>}{s?.status === 'in_house' && <Button size="sm" onClick={() => onAct('out')}>Check out</Button>}</span>
    </li>
  );
}
