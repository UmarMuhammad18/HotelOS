import { useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { useSend } from '../lib/hooks';
import type { Task } from '../lib/types';
import { Button, Dialog, Field, toast } from '../ui';
import { RoomSelect } from '../staff/bits';
import { startHere, useSheets } from '../staff/sheets';

export function EmergencyDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <Dialog open={open} onClose={onClose} title="Report an emergency"><EmergencyForm onClose={onClose} /></Dialog>;
}
function EmergencyForm({ onClose }: { onClose: () => void }) {
  const [roomId, setRoom] = useState('');
  const [details, setDetails] = useState('');
  const { openTask } = useSheets();
  const send = useSend((body: { roomId?: string; details: string }) => api<Task>('/emergency', { body }), ['tasks', 'overview', 'rooms', 'notifications']);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send.mutate({ roomId: roomId || undefined, details: details.trim() }, { onSuccess: (t) => { onClose(); toast('Security and the front desk have been alerted'); openTask(t.id); } });
  };
  return (
    <form className="stack" onSubmit={submit}>
      <p className="callout callout--bad">If anyone is in danger, call the emergency services first. This alerts security and the front desk at this hotel; it does not call them for you.</p>
      <Field label="Where" hint="Leave blank if it is not in a guest room, and say where below."><RoomSelect value={roomId} onChange={setRoom} empty="Not in a room" /></Field>
      <Field label="What is happening" error={send.error?.message}><textarea required ref={startHere} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Smoke in the corridor by the lifts" /></Field>
      <div className="dialog__foot"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="danger" busy={send.isPending} disabled={!details.trim()}>Alert security now</Button></div>
    </form>
  );
}
