import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ApiError, api } from '../lib/api';
import { ago, day, money } from '../lib/format';
import { useApi, useProperty, useSend } from '../lib/hooks';
import type { Housekeeping, Room, Task } from '../lib/types';
import { Button, Dialog, Empty, ErrorState, Field, roomState, roomStateLabel, Segmented, Skeleton, Tag, toast } from '../ui';
import { TaskRow, typeLabel } from './bits';
import { byUrgency, housekeepingLabel, nextStep, plural } from './logic';
import { NewTask } from './NewTask';
import { startHere } from './sheets';

export type RoomPatch = Partial<Pick<Room, 'housekeeping' | 'outOfOrder' | 'doNotDisturb' | 'note'>>;
export const useRoomPatch = () => useSend(({ id, patch }: { id: string; patch: RoomPatch }) => api<Room>(`/rooms/${id}`, { method: 'PATCH', body: patch }), ['rooms', 'overview']);

/** Opens by room id, or by room number for links written in plain words. */
export function RoomSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const rooms = useApi<Room[]>('/rooms', undefined, !!id);
  const known = rooms.data?.find((r) => r.id === id || r.number === id);
  return <Dialog open={!!id} onClose={onClose} title={known ? `Room ${known.number}` : 'Room'} sheet>
    {id && (rooms.isPending ? <Skeleton height={96} count={3} /> : <RoomBody key={known?.id ?? id} id={known?.id ?? id} onClose={onClose} />)}
  </Dialog>;
}
function RoomBody({ id, onClose }: { id: string; onClose: () => void }) {
  const room = useApi<Room & { tasks: Task[] }>(`/rooms/${id}`);
  const patch = useRoomPatch();
  const property = useProperty();
  const [adding, setAdding] = useState(false);
  const [closing, setClosing] = useState(false);
  if (room.isPending) return <Skeleton height={96} count={3} />;
  if (room.error || !room.data) return room.error instanceof ApiError && room.error.status === 404
    ? <Empty title="This room isn't here" action={<Button onClick={onClose}>Close</Button>}>It may belong to another hotel. Switch hotel and try again.</Empty>
    : <ErrorState error={room.error} retry={() => room.refetch()} />;
  const r = room.data;
  const send = (p: RoomPatch, done?: string) => patch.mutate({ id: r.id, patch: p }, { onSuccess: () => { if (done) toast(done); }, onError: toast.error });
  const step = nextStep(r);
  const state = roomState(r);
  const tasks = (r.tasks ?? []).filter((t) => t.status !== 'done' && t.status !== 'cancelled').sort(byUrgency);

  return (
    <>
      <div className="sheet__room">
        <span className="tagkey" data-state={state} aria-hidden>{r.number}</span>
        <div className="stack stack--tight">
          <div className="cluster"><b>{roomStateLabel[state]}</b>{r.arrivingToday && <Tag tone="info">Arriving today</Tag>}{r.departingToday && <Tag tone="warn">Leaving today</Tag>}{r.doNotDisturb && <Tag tone="bad">Do not disturb</Tag>}</div>
          <p className="muted small">{typeLabel[r.type]}, floor {r.floor}, {money(r.rateMinor, property?.currency, true)} a night</p>
          <p className="muted small">{r.lastCleanedAt ? `Last cleaned ${ago(r.lastCleanedAt)}` : 'No cleaning recorded'}</p>
        </div>
      </div>

      {r.guest && <Link className="guestcard" to={`/app/guests/${r.guest.guestId}`}><span><b>{r.guest.name}</b><small>{r.occupied ? 'Staying' : 'Booked'} until {day(r.guest.checkOut)}</small></span>{r.guest.vip && <Tag tone="brand">VIP</Tag>}</Link>}

      {r.outOfOrder
        ? <div className="callout callout--bad"><p><b>Out of order.</b> {r.note ?? 'No reason given.'}</p><Button size="sm" busy={patch.isPending} onClick={() => send({ outOfOrder: false, note: null }, `Room ${r.number} is back in use`)}>Put back in use</Button></div>
        : <section className="stack stack--tight" aria-label="Housekeeping"><h3>Housekeeping</h3>
          {step && <Button variant="primary" size="lg" block busy={patch.isPending} onClick={() => send({ housekeeping: step.to })}>{step.label}</Button>}
          <Segmented label="Housekeeping state" value={r.housekeeping} options={(Object.keys(housekeepingLabel) as Housekeeping[]).map((h) => ({ value: h, label: housekeepingLabel[h] }))} onChange={(h) => h !== r.housekeeping && send({ housekeeping: h })} />
          {r.note && <p className="callout">{r.note}</p>}
        </section>}

      <section className="stack stack--tight" aria-label="Tasks">
        <div className="between"><h3>{tasks.length ? plural(tasks.length, 'open task') : 'No open tasks'}</h3><Button size="sm" onClick={() => setAdding(true)}>New task</Button></div>
        {tasks.length > 0 && <ul className="rows">{tasks.map((t) => <TaskRow key={t.id} task={t} />)}</ul>}
      </section>

      <section className="stack stack--tight" aria-label="Room settings">
        <label className="check"><input type="checkbox" checked={r.doNotDisturb} disabled={patch.isPending || (!r.occupied && !r.doNotDisturb)} onChange={(e) => send({ doNotDisturb: e.target.checked })} /><span><b>Do not disturb</b><small>{r.occupied ? 'Tells the team not to knock' : 'Only for rooms with a guest in them'}</small></span></label>
        {!r.outOfOrder && (r.occupied ? <p className="muted small">To take this room out of order, check the guest out first.</p> : closing ? <CloseRoom busy={patch.isPending} onCancel={() => setClosing(false)} onSave={(note) => { setClosing(false); send({ outOfOrder: true, note }, `Room ${r.number} is out of order`); }} />
          : <div><Button variant="quiet" size="sm" onClick={() => setClosing(true)}>Take out of order</Button></div>)}
      </section>
      <NewTask open={adding} onClose={() => setAdding(false)} seed={{ roomId: r.id, guestId: r.occupied ? r.guest?.guestId : null }} />
    </>
  );
}
function CloseRoom({ busy, onCancel, onSave }: { busy: boolean; onCancel: () => void; onSave: (note: string) => void }) {
  const [note, setNote] = useState('');
  return (
    <form className="callout stack" onSubmit={(e: FormEvent) => { e.preventDefault(); if (note.trim()) onSave(note.trim()); }}>
      <Field label="Why is it out of order?" hint="Everyone who opens this room sees the reason."><input required ref={startHere} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Leak under the basin" /></Field>
      <div className="cluster"><Button type="submit" size="sm" variant="danger" busy={busy} disabled={!note.trim()}>Take out of order</Button><Button size="sm" onClick={onCancel}>Keep in use</Button></div>
    </form>
  );
}
