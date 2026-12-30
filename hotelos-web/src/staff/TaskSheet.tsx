import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ApiError, api } from '../lib/api';
import { day, departmentLabel, priorityLabel, statusLabel, time } from '../lib/format';
import { useApi, useProperty, useSend, useSession } from '../lib/hooks';
import type { Priority, Task, TaskEvent } from '../lib/types';
import { Button, Dialog, Empty, ErrorState, Field, Segmented, Skeleton, Tag, toast } from '../ui';
import { DepartmentOptions, Due, PriorityTag, sourceLabel, StaffSelect, statusTone } from './bits';
import { assignTo, columns, moveTo, today, type Column, type TaskPatch } from './logic';
import { useSheets } from './sheets';
import { useTaskPatch } from './useTaskPatch';

type Detail = Task & { events: TaskEvent[] };

export function TaskSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  return <Dialog open={!!id} onClose={onClose} title="Task" sheet>{id && <TaskBody key={id} id={id} onClose={onClose} />}</Dialog>;
}
function TaskBody({ id, onClose }: { id: string; onClose: () => void }) {
  const task = useApi<Detail>(`/tasks/${id}`);
  const patch = useTaskPatch();
  const me = useSession()!.user.id;
  const tz = useProperty()?.timezone;
  const { openRoom } = useSheets();
  const [note, setNote] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const addNote = useSend((text: string) => api<TaskEvent>(`/tasks/${id}/notes`, { body: { text } }), ['tasks']);
  if (task.isPending) return <Skeleton height={96} count={3} />;
  if (task.error || !task.data) return task.error instanceof ApiError && task.error.status === 404
    ? <Empty title="This task isn't here" action={<Button onClick={onClose}>Close</Button>}>It may belong to another hotel. Switch hotel and try again.</Empty>
    : <ErrorState error={task.error} retry={() => task.refetch()} />;
  const t = task.data;
  const send = (p: TaskPatch, after?: () => void) => patch.mutate({ task: t, patch: p }, { onSuccess: after });
  const submit = (e: FormEvent) => { e.preventDefault(); if (note.trim()) addNote.mutate(note.trim(), { onSuccess: () => setNote('') }); };
  const when = (iso: string) => (today(tz, new Date(iso)) === today(tz) ? time(iso, tz) : `${day(iso, tz)}, ${time(iso, tz)}`);
  const events = [...(t.events ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <>
      <div className="stack stack--tight">
        <div className="cluster"><Tag tone={statusTone[t.status]}>{statusLabel[t.status]}</Tag><PriorityTag priority={t.priority} /><Due task={t} /></div>
        <h3 className="sheet__title">{t.title}</h3>
        {t.description && <p className="prose">{t.description}</p>}
        <p className="muted small">{t.ref}. {sourceLabel[t.source]}, {when(t.createdAt)}.</p>
        <div className="cluster">
          {t.roomId && <Button size="sm" onClick={() => openRoom(t.roomId!)}>Room {t.roomNumber}</Button>}
          {t.guestId && <Link className="btn btn--secondary btn--sm" to={`/app/guests/${t.guestId}`}>{t.guestName ?? 'Guest'}</Link>}
        </div>
      </div>

      {t.status === 'cancelled'
        ? <div className="callout"><p>This task was cancelled.</p><Button size="sm" onClick={() => send({ status: 'open', assigneeId: null })}>Reopen task</Button></div>
        : <Segmented label="Status" value={t.status as Column} options={columns.map((c) => ({ value: c, label: statusLabel[c] }))} onChange={(c) => c !== t.status && send(moveTo(t, c, me))} />}

      <div className="pair">
        <Field label="Who"><StaffSelect value={t.assignee?.id ?? ''} department={t.department} onChange={(a) => send(assignTo(t, a || null))} /></Field>
        <Field label="Priority"><select value={t.priority} onChange={(e) => send({ priority: e.target.value as Priority })}>{(Object.keys(priorityLabel) as Priority[]).map((p) => <option key={p} value={p}>{priorityLabel[p]}</option>)}</select></Field>
        <Field label="Department"><select value={t.department} onChange={(e) => { const department = e.target.value as Task['department']; send({ department }, () => toast(`Moved to ${departmentLabel[department].toLowerCase()}`)); }}><DepartmentOptions /></select></Field>
        {t.assignee?.id !== me && t.status !== 'done' && t.status !== 'cancelled' && <div className="field field--end"><Button onClick={() => send(assignTo(t, me))}>Give it to me</Button></div>}
      </div>

      <form className="stack stack--tight" onSubmit={submit}>
        <Field label="Add a note" error={addNote.error?.message}><textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Part ordered, back tomorrow morning" /></Field>
        <div><Button type="submit" size="sm" busy={addNote.isPending} disabled={!note.trim()}>Add note</Button></div>
      </form>

      <section className="stack stack--tight" aria-label="History"><h3>History</h3>
        {events.length === 0 ? <p className="muted">Nothing recorded yet.</p>
          : <ol className="timeline">{events.map((e) => <li key={e.id} data-kind={e.kind}><p>{e.text}</p><small>{e.actor}, {when(e.createdAt)}</small></li>)}</ol>}
      </section>

      {t.status !== 'done' && t.status !== 'cancelled' && (cancelling
        ? <div className="callout"><p>Cancel this task? It leaves everyone's list but stays in the history.</p><div className="cluster"><Button size="sm" variant="danger" onClick={() => { setCancelling(false); send({ status: 'cancelled' }, () => toast('Task cancelled')); }}>Cancel task</Button><Button size="sm" onClick={() => setCancelling(false)}>Keep it</Button></div></div>
        : <div><Button size="sm" variant="quiet" onClick={() => setCancelling(true)}>Cancel this task</Button></div>)}
    </>
  );
}
