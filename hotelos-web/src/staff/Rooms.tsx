import { Search } from 'lucide-react';
import { useState } from 'react';
import { ago } from '../lib/format';
import { useApi } from '../lib/hooks';
import type { Room } from '../lib/types';
import { Button, Empty, ErrorState, PageHead, Panel, Rack, roomState, roomStateLabel, Segmented, Skeleton, Tag, toast, type RoomState } from '../ui';
import { typeLabel } from './bits';
import { rackCols } from './bits';
import { byCleaningNeed, countStates, filterRooms, housekeepingLabel, nextStep, plural } from './logic';
import { useRoomPatch } from './RoomSheet';
import { useFilters, useSheets } from './sheets';

export default function Rooms() {
  const rooms = useApi<Room[]>('/rooms');
  const { get, put } = useFilters();
  const { openRoom } = useSheets();
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const patch = useRoomPatch();
  const view = get('view') === 'list' ? 'list' : 'rack';
  const f = { floor: get('floor'), state: get('state'), type: get('type'), arriving: get('arriving') === '1', todo: get('todo') === '1', q: get('q') };
  const filtered = !!(f.floor || f.state || f.type || f.arriving || f.todo || f.q);
  const all = rooms.data ?? [];
  const shown = filterRooms(all, f);
  const counts = countStates(filterRooms(all, { ...f, state: '' }));
  const dirty = all.filter((r) => !r.outOfOrder && r.housekeeping === 'dirty');
  const vacant = dirty.filter((r) => !r.occupied).length;
  const stayover = dirty.length - vacant;
  const floors = [...new Set(all.map((r) => r.floor))].sort((a, b) => b - a);

  const step = (r: Room) => {
    const next = nextStep(r);
    if (!next) return;
    const was = r.housekeeping;
    const hold = (on: boolean) => setBusy((s) => { const n = new Set(s); if (on) n.add(r.id); else n.delete(r.id); return n; });
    hold(true);
    patch.mutateAsync({ id: r.id, patch: { housekeeping: next.to } }).then(
      () => toast(`Room ${r.number}: ${housekeepingLabel[next.to].toLowerCase()}`, { label: 'Undo', run: () => patch.mutate({ id: r.id, patch: { housekeeping: was } }, { onError: toast.error }) }), toast.error,
    ).finally(() => hold(false));
  };

  return (
    <>
      <PageHead title="Rooms" sub={rooms.data ? `${dirty.length ? `${[vacant && plural(vacant, 'empty room'), stayover && plural(stayover, 'occupied room')].filter(Boolean).join(' and ')} to clean` : 'Nothing waiting to be cleaned'}. ${plural(all.filter((r) => roomState(r) === 'ready').length, 'room is', 'rooms are')} ready.` : 'Every key in the building.'}>
        <Segmented label="View" value={view} onChange={(v) => put({ view: v === 'list' ? 'list' : '' })} options={[{ value: 'rack', label: 'Rack' }, { value: 'list', label: 'List' }]} />
      </PageHead>
      <div className="filters">
        <div className="search"><Search size={18} aria-hidden /><input className="input" type="search" inputMode="search" aria-label="Find a room or guest" placeholder="Room or guest" value={f.q} onChange={(e) => put({ q: e.target.value })} /></div>
        <select className="input" aria-label="Floor" value={f.floor} onChange={(e) => put({ floor: e.target.value })}><option value="">All floors</option>{floors.map((n) => <option key={n} value={n}>Floor {n}</option>)}</select>
        <select className="input" aria-label="Room type" value={f.type} onChange={(e) => put({ type: e.target.value })}><option value="">All types</option>{Object.entries(typeLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <button type="button" className="chip" aria-pressed={f.todo} onClick={() => put({ todo: f.todo ? '' : '1' })}>To clean</button>
        <button type="button" className="chip" aria-pressed={f.arriving} onClick={() => put({ arriving: f.arriving ? '' : '1' })}>Arriving today</button>
        {filtered && <Button variant="quiet" onClick={() => put({ q: '', floor: '', type: '', state: '', arriving: '', todo: '' })}>Clear filters</Button>}
      </div>
      <div className="keyboard__legend keyboard__legend--bar" role="group" aria-label="Room state">{(Object.keys(roomStateLabel) as RoomState[]).map((s) =>
        <button key={s} type="button" aria-pressed={f.state === s} onClick={() => put({ state: f.state === s ? '' : s })}><i data-state={s} aria-hidden />{roomStateLabel[s]} <b>{counts[s]}</b></button>)}</div>

      {rooms.isPending ? <Skeleton height={44} count={8} /> : rooms.error ? <ErrorState error={rooms.error} retry={() => rooms.refetch()} />
        : all.length === 0 ? <Empty title="No rooms yet">An administrator can import rooms in Settings.</Empty>
          : shown.length === 0 ? <Empty title="No rooms match" action={<Button onClick={() => put({ q: '', floor: '', type: '', state: '', arriving: '', todo: '' })}>Clear filters</Button>}>Try another floor or state.</Empty>
            : view === 'rack' ? <section className="keyboard" aria-label="Key rack" style={rackCols(shown)}><Rack rooms={shown} onSelect={openRoom} keySize={64} /></section>
              : <Panel className="flush"><ul className="roomlist" aria-label={plural(shown.length, 'room')}>{[...shown].sort(byCleaningNeed).map((r) => {
                const next = nextStep(r);
                const state = roomState(r);
                return <li key={r.id}>
                  <button type="button" className="tagkey" data-state={state} onClick={() => openRoom(r.id)} aria-label={`Open room ${r.number}`}>{r.number}</button>
                  <button type="button" className="roomlist__main" tabIndex={-1} onClick={() => openRoom(r.id)}>
                    <span><b>{r.outOfOrder ? 'Out of order' : housekeepingLabel[r.housekeeping]}</b>{r.note && <small>{r.note}</small>}</span>
                    <span className="roomlist__guest">{r.guest ? r.guest.name : r.occupied ? 'Occupied' : 'Vacant'}<small>{typeLabel[r.type]}{r.lastCleanedAt && `, cleaned ${ago(r.lastCleanedAt)}`}</small></span>
                    <span className="cluster">{r.arrivingToday && <Tag tone="info">Arriving</Tag>}{r.departingToday && <Tag tone="warn">Leaving</Tag>}{r.doNotDisturb && <Tag tone="bad">Do not disturb</Tag>}{r.openTasks > 0 && <Tag>{plural(r.openTasks, 'task')}</Tag>}</span>
                  </button>
                  {next ? <Button className="roomlist__step" variant={r.housekeeping === 'dirty' && r.arrivingToday ? 'primary' : 'secondary'} busy={busy.has(r.id)} aria-label={`${next.label}, room ${r.number}`} onClick={() => step(r)}>{next.label}</Button> : <span className="roomlist__step muted small">{r.outOfOrder ? 'Closed' : 'Nothing to do'}</span>}
                </li>;
              })}</ul></Panel>}
    </>
  );
}
