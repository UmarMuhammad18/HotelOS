import { useState } from 'react';
import { ApiError, api } from '../lib/api';
import { day, money } from '../lib/format';
import { useApi, useProperty, useSend } from '../lib/hooks';
import type { Room, Stay } from '../lib/types';
import { Button, ButtonLink, Dialog, Empty, ErrorState, roomState, Skeleton, toast } from '../ui';
import { typeLabel } from './bits';
import { FolioLines, PaymentForm, useDesk, useFolio } from './Folio';
import { keptForOther, plural, roomChoices, shortened, today } from './logic';
import { startHere } from './sheets';

const touched = ['guests', 'rooms', 'overview', 'tasks', 'inbox', 'stays'];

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
  const desk = useDesk();
  const folio = useFolio(stay.id, desk);
  const early = today(property?.timezone) < stay.checkOut;
  const [agreed, setAgreed] = useState(false);
  const [paid, setPaid] = useState(false);
  const send = useSend((force: boolean) => api<Stay>(`/stays/${stay.id}/check-out`, { body: force ? { force: true } : {} }), touched);
  const refused = send.error instanceof ApiError && send.error.code === 'balance_due';
  const done = () => { onClose(); toast(`${name} is checked out. ${stay.roomNumber ? `Room ${stay.roomNumber}` : 'The room'} is on the cleaning list`); };
  const cash = (n: number) => money(n, property?.currency);
  if (desk && folio.isPending) return <Skeleton height={60} count={3} />;
  if (desk && !folio.data) return <ErrorState error={folio.error} retry={() => folio.refetch()} />;

  const f = folio.data;
  const owed = f ? f.balanceMinor : refused ? Math.max(1, stay.balanceMinor) : stay.balanceMinor;
  // Leaving early changes the bill, and only the server knows by how much, so the first press works that out.
  const collect = owed > 0 && (refused || (desk && (!early || paid || shortened(f!, stay))));
  return (
    <>
      <p>Room {stay.roomNumber ?? 'not set'}, booked until {day(stay.checkOut)}. Checking out frees the room and asks housekeeping to turn it over.</p>
      {owed <= 0 ? <p role="status">{owed < 0 ? <><b>{cash(-owed)}</b> is owed back to the guest. Refund it before they go.</> : 'The bill is settled.'}</p>
        : !collect ? <p>The bill shows <b>{cash(owed)}</b> still to pay.{early && ' They are leaving early, so nights they will not use come off first. If anything is left, you can take payment in the next step.'}</p>
          : f ? <>
            <p role="alert"><b>{cash(owed)} is still to pay.</b>{early && ' Nights they will not use have been taken off.'}</p>
            <details className="more-types"><summary>See the bill</summary><FolioLines folio={f} /></details>
            <PaymentForm key={owed} stayId={stay.id} folio={f} onPaid={() => { setPaid(true); send.reset(); }} />
            <details className="more-types"><summary>Check out without payment</summary>
              <label className="check"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /><span>I understand {cash(owed)} will still be owed<small>This is noted in the activity log.</small></span></label>
              <Button variant="danger" disabled={!agreed} busy={send.isPending} onClick={() => send.mutate(true, { onSuccess: done })}>Check out with balance owing</Button></details>
          </> : <div className="callout callout--bad" role="alert"><p><b>{send.error!.message}</b> Ask the front desk to take payment, then check the guest out.</p></div>}
      {send.error && !refused && <p className="field__error" role="alert">{send.error.message}</p>}
      <div className="dialog__foot"><Button onClick={onClose}>{collect ? 'Close' : 'Cancel'}</Button>
        {!collect && <Button ref={paid && owed <= 0 ? startHere : undefined} variant="primary" busy={send.isPending} onClick={() => send.mutate(false, { onSuccess: done })}>Check out</Button>}</div>
    </>
  );
}
