import { useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { priorityLabel } from '../lib/format';
import { useSend, useSession } from '../lib/hooks';
import type { Department, Priority, Task } from '../lib/types';
import { Button, Dialog, Field, toast } from '../ui';
import { DepartmentOptions, RoomSelect, StaffSelect } from './bits';
import { startHere, useSheets } from './sheets';

export interface TaskSeed { roomId?: string | null; guestId?: string | null; guestName?: string | null; title?: string; department?: Department }
const soon: Record<string, number> = { '30': 30, '60': 60, '120': 120, '240': 240 };

export function NewTask({ open, onClose, seed }: { open: boolean; onClose: () => void; seed?: TaskSeed }) {
  return <Dialog open={open} onClose={onClose} title="New task"><NewTaskForm onClose={onClose} seed={seed} /></Dialog>;
}
function NewTaskForm({ onClose, seed }: { onClose: () => void; seed?: TaskSeed }) {
  const mine = useSession()?.user.department;
  const { openTask } = useSheets();
  const [v, set] = useState({ title: seed?.title ?? '', description: '', department: seed?.department ?? mine ?? ('front_desk' as Department), priority: 'normal' as Priority, roomId: seed?.roomId ?? '', assigneeId: '', due: '' });
  const put = <K extends keyof typeof v>(k: K, value: (typeof v)[K]) => set((o) => ({ ...o, [k]: value }));
  const send = useSend((body: Record<string, unknown>) => api<Task>('/tasks', { body }), ['tasks', 'overview', 'rooms', 'guests', 'staff']);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send.mutate({
      title: v.title.trim(), description: v.description.trim() || undefined, department: v.department, priority: v.priority, roomId: v.roomId || undefined,
      guestId: seed?.guestId || undefined, assigneeId: v.assigneeId || undefined, dueAt: v.due ? new Date(Date.now() + soon[v.due] * 60000).toISOString() : undefined,
    }, { onSuccess: (t) => { onClose(); toast('Task created', { label: 'Open', run: () => openTask(t.id) }); } });
  };
  return (
    <form className="stack" onSubmit={submit}>
      {seed?.guestName && <p className="muted">For {seed.guestName}</p>}
      <Field label="What needs doing"><input required ref={startHere} maxLength={140} value={v.title} onChange={(e) => put('title', e.target.value)} placeholder="Replace the kettle" /></Field>
      <div className="pair">
        <Field label="Room"><RoomSelect value={v.roomId} onChange={(id) => put('roomId', id)} /></Field>
        <Field label="Department"><select value={v.department} onChange={(e) => put('department', e.target.value as Department)}><DepartmentOptions /></select></Field>
        <Field label="Priority"><select value={v.priority} onChange={(e) => put('priority', e.target.value as Priority)}>{(['low', 'normal', 'high'] as Priority[]).map((p) => <option key={p} value={p}>{priorityLabel[p]}</option>)}</select></Field>
        <Field label="Needed"><select value={v.due} onChange={(e) => put('due', e.target.value)}><option value="">Usual time for this job</option><option value="30">Within 30 minutes</option><option value="60">Within an hour</option><option value="120">Within 2 hours</option><option value="240">Within 4 hours</option></select></Field>
      </div>
      <Field label="Who"><StaffSelect value={v.assigneeId} onChange={(id) => put('assigneeId', id)} department={v.department} /></Field>
      <Field label="Details (optional)" error={send.error?.message}><textarea value={v.description} onChange={(e) => put('description', e.target.value)} /></Field>
      <div className="dialog__foot"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" busy={send.isPending} disabled={!v.title.trim()}>Create task</Button></div>
    </form>
  );
}
