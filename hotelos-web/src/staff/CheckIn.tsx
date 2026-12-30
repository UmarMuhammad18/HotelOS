import { useState } from 'react';
import { ApiError, api } from '../lib/api';
import { day, money } from '../lib/format';
import { useApi, useProperty, useSend } from '../lib/hooks';
import type { Room, Stay } from '../lib/types';
import { Button, ButtonLink, Dialog, Empty, ErrorState, roomState, Skeleton, toast } from '../ui';
import { typeLabel } from './bits';
import { keptForOther, plural, roomChoices, today } from './logic';

const touched = ['guests', 'rooms', 'overview', 'tasks', 'inbox'];

export function CheckIn({ open, onClose, stay, name }: { open: boolean; onClose: () => void; stay: Stay; name: string }) {
  return <Dialog open={open} onClose={onClose} title={`Check in ${name}`}><CheckInBody onClose={onClose} stay={stay} name={name} /></Dialog>;
}
function CheckInBody({ onClose, stay, name }: { onClose: () => void; stay: Stay; name: string }) {
  const rooms = useApi<Room[]>('/rooms');
  const [picked, setPicked] = useState<string | null>(null);
  const send = useSend((roomId: string) => api<Stay>(`/stays/${stay.id}/check-in`, { body: { roomId } }), touched);
  if (rooms.isPending) return <Skeleton height={160} />;
  if (rooms.error) return <ErrorState error={rooms.error} retry={() => rooms.refetch()} />;
  const { right, other } = roomChoices(rooms.data, stay);
  const first = right.find((r) => !keptForOther(r, stay));
  const chosen = [...right, ...other].find((r) => r.id === (picked ?? first?.id));
  const planned = rooms.data.find((r) => r.id === stay.roomId);
  const type = typeLabel[stay.roomType].toLowerCase();
  const waiting = rooms.data.filter((r) => r.type === stay.roomType && !r.occupied && ['dirty', 'cleaning'].includes(roomState(r))).length;
  const keys = (list: Room[]) => <div className="keypick">{list.map((r) => (
    <label key={r.id}><input type="radio" name="room" value={r.id} checked={chosen?.id === r.id} onChange={() => setPicked(r.id)} /><span className="tagkey" data-state="ready">{r.number}</span>
      <small>{r.id === stay.roomId ? 'Planned' : keptForOther(r, stay) ? 'Kept for another guest' : r.housekeeping === 'inspected' ? 'Inspected' : 'Clean'}</small></label>))}</div>;

  return (
    <>
      <p>{typeLabel[stay.roomType]} room, {plural(stay.nights, 'night')}, {plural(stay.adults, 'adult')}. Leaves {day(stay.checkOut)}.</p>
      {planned && !right.some((r) => r.id === planned.id) && <p className="callout">Room {planned.number} was planned for this stay but it is not ready. Choose another, or wait for housekeeping.</p>}
      {right.length > 0 ? <fieldset className="plain"><legend>Ready {type} rooms</legend>{keys(right)}</fieldset>
        : <Empty title={`No ${type} room is ready`} action={<ButtonLink to={`/app/rooms?view=list&type=${stay.roomType}`} size="sm">See {type} rooms</ButtonLink>}>{waiting ? `${plural(waiting, 'vacant room is', 'vacant rooms are')} still to be cleaned.` : 'None are free to clean either. You can offer another type below.'}</Empty>}
      {other.length > 0 && <details className="more-types"><summary>Offer a different type ({other.length} ready)</summary>{(['standard', 'deluxe', 'suite'] as const).filter((t) => other.some((r) => r.type === t)).map((t) => <fieldset className="plain" key={t}><legend>{typeLabel[t]}</legend>{keys(other.filter((r) => r.type === t))}</fieldset>)}<p className="muted small">Giving a different type does not change the rate.</p></details>}
      {send.error && <p className="field__error" role="alert">{send.error.message}</p>}
      <div className="dialog__foot"><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!chosen} busy={send.isPending}
        onClick={() => chosen && send.mutate(chosen.id, { onSuccess: () => { onClose(); toast(`${name} is checked in to room ${chosen.number}`); } })}>{chosen ? `Check in to room ${chosen.number}` : 'Choose a room'}</Button></div>
    </>
  );
}

export function CheckOut({ open, onClose, stay, name }: { open: boolean; onClose: () => void; stay: Stay; name: string }) {
  return <Dialog open={open} onClose={onClose} title={`Check out ${name}`}><CheckOutBody onClose={onClose} stay={stay} name={name} /></Dialog>;
}
function CheckOutBody({ onClose, stay, name }: { onClose: () => void; stay: Stay; name: string }) {
  const property = useProperty();
  const early = today(property?.timezone) < stay.checkOut;
  const [agreed, setAgreed] = useState(false);
  const send = useSend((force: boolean) => api<Stay>(`/stays/${stay.id}/check-out`, { body: force ? { force: true } : {} }), touched);
  const owed = send.error instanceof ApiError && send.error.code === 'balance_due';
  const done = () => { onClose(); toast(`${name} is checked out. Room ${stay.roomNumber ?? ''} is on the cleaning list`); };
  return (
    <>
      <p>Room {stay.roomNumber ?? 'not set'}, booked until {day(stay.checkOut)}. Checking out frees the room and asks housekeeping to turn it over.</p>
      {!owed && <p>{stay.balanceMinor > 0 ? <>The bill shows <b>{money(stay.balanceMinor, property?.currency)}</b> still to pay.{early && ' They are leaving early, so nights they will not use come off first.'}</> : 'The bill is settled.'}</p>}
      {owed && <div className="callout callout--bad stack stack--tight" role="alert"><p><b>{send.error!.message}</b> Take payment first, or check out and leave the amount owing on the bill.</p>
        <label className="check"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /><span>I understand the balance will still be owed</span></label></div>}
      {send.error && !owed && <p className="field__error" role="alert">{send.error.message}</p>}
      <div className="dialog__foot"><Button onClick={onClose}>{owed ? 'Keep the stay open' : 'Cancel'}</Button>
        {owed ? <Button variant="danger" disabled={!agreed} busy={send.isPending} onClick={() => send.mutate(true, { onSuccess: done })}>Check out with balance owing</Button>
          : <Button variant="primary" busy={send.isPending} onClick={() => send.mutate(false, { onSuccess: done })}>Check out</Button>}</div>
    </>
  );
}
