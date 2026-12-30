import { Search } from 'lucide-react';
import { useState, type DragEvent } from 'react';
import { departmentLabel, statusLabel } from '../lib/format';
import { useApi, useProperty, useSession } from '../lib/hooks';
import type { Task } from '../lib/types';
import { Button, ErrorState, PageHead, Segmented, Skeleton, toast } from '../ui';
import { DepartmentOptions, Due, initials, place, PriorityTag } from './bits';
import { board, columns, matches, moveTo, today, type Column } from './logic';
import { NewTask } from './NewTask';
import { useDebounced, useFilters, useSheets } from './sheets';
import { useTaskPatch } from './useTaskPatch';

const nextMove: Record<Column, { to: Column; label: string }> = {
  open: { to: 'assigned', label: 'Take it' }, assigned: { to: 'in_progress', label: 'Start' }, in_progress: { to: 'done', label: 'Mark done' }, done: { to: 'in_progress', label: 'Reopen' },
};
const nothing: Record<Column, string> = { open: 'Nothing is waiting to be picked up.', assigned: 'Nothing assigned and waiting to start.', in_progress: 'No one has started a task here.', done: 'Finished tasks from today appear here.' };

export default function Tasks() {
  const me = useSession()!.user;
  const tz = useProperty()?.timezone;
  const { get, put } = useFilters();
  const { openTask } = useSheets();
  const patch = useTaskPatch();
  const [adding, setAdding] = useState(false);
  const [over, setOver] = useState<Column | null>(null);
  const [allDone, setAllDone] = useState(false);
  const mine = get('assignee') === 'me';
  // Team members start on their own department; "all" in the address means they chose to see everyone's.
  const dept = get('department') || (me.role === 'staff' && me.department && !mine ? me.department : 'all');
  const q = get('q');
  const col = (columns.includes(get('status') as Column) ? get('status') : 'open') as Column;
  const wide = useDebounced(q.trim());
  const active = useApi<Task[]>('/tasks', { status: 'active' });
  const finished = useApi<Task[]>('/tasks', { status: 'done', q: wide });
  const f = { department: dept === 'all' ? '' : dept, assignee: mine ? me.id : '', q };
  const lists = board([finished.data ?? [], active.data ?? []], (t) => matches(t, f) && (t.status !== 'done' || !!q || (!!t.completedAt && today(tz, new Date(t.completedAt)) === today(tz))));

  const move = (t: Task, to: Column) => {
    if (t.status === to) return;
    const back = { status: t.status, assigneeId: t.assignee?.id ?? null };
    patch.mutate({ task: t, patch: moveTo(t, to, me.id) }, { onSuccess: () => toast(to === 'assigned' && !t.assignee ? 'Assigned to you' : `Moved to ${statusLabel[to].toLowerCase()}`, { label: 'Undo', run: () => patch.mutate({ task: { ...t, status: to }, patch: back }) }) });
  };
  const drop = (e: DragEvent, to: Column) => {
    e.preventDefault(); setOver(null);
    const t = columns.flatMap((c) => lists[c]).find((x) => x.id === e.dataTransfer.getData('text/plain'));
    if (t) move(t, to);
  };

  return (
    <>
      <PageHead title="Tasks" sub={active.data ? `${lists.open.length} waiting, ${lists.assigned.length + lists.in_progress.length} in hand.` : 'Every job in the hotel.'}><Button variant="primary" onClick={() => setAdding(true)}>New task</Button></PageHead>
      <div className="filters">
        <div className="search"><Search size={18} aria-hidden /><input className="input" type="search" aria-label="Search tasks" placeholder="Task, room or guest" value={q} onChange={(e) => put({ q: e.target.value })} /></div>
        <select className="input" aria-label="Department" value={dept} onChange={(e) => put({ department: e.target.value })}><option value="all">All departments</option><DepartmentOptions /></select>
        <button type="button" className="chip" aria-pressed={mine} onClick={() => put({ assignee: mine ? '' : 'me' })}>Mine only</button>
      </div>
      <div className="boardtabs"><Segmented label="Status" value={col} onChange={(c) => put({ status: c })} options={columns.map((c) => ({ value: c, label: `${statusLabel[c]} ${lists[c].length}` }))} /></div>
      {active.isPending ? <Skeleton height={96} count={4} /> : active.error ? <ErrorState error={active.error} retry={() => active.refetch()} /> : (
        <div className="board">{columns.map((c) => (
          <section key={c} className="board__col" data-current={c === col || undefined} data-over={over === c || undefined} aria-label={statusLabel[c]}
            onDragOver={(e) => { e.preventDefault(); if (over !== c) setOver(c); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }} onDrop={(e) => drop(e, c)}>
            <h2>{c === 'done' && !q ? 'Done today' : statusLabel[c]} <span className="num">{lists[c].length}</span></h2>
            {c === 'done' && finished.error ? <ErrorState error={finished.error} retry={() => finished.refetch()} /> : c === 'done' && finished.isPending ? <Skeleton height={72} count={2} />
              : lists[c].length === 0 ? <p className="board__none">{q || mine || dept !== 'all' ? 'Nothing here matches your filters.' : nothing[c]}</p>
                : <><ul>{(c === 'done' && !allDone && lists.done.length > 12 ? lists.done.slice(0, 10) : lists[c]).map((t) => <li key={t.id} className="card" draggable data-alarm={t.priority === 'emergency' && c !== 'done' ? '' : undefined}
                  onDragStart={(e) => { e.dataTransfer.setData('text/plain', t.id); e.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => setOver(null)}>
                  <button type="button" className="card__open" onClick={() => openTask(t.id)}><b>{t.title}</b></button>
                  <p className="row__meta"><span><b>{place(t)}</b></span>{dept === 'all' && <span>{departmentLabel[t.department]}</span>}{t.guestName && <span>{t.guestName}</span>}</p>
                  <div className="card__foot">{t.assignee && <span className="face" title={t.assignee.name}><span className="sr-only">{t.assignee.name}</span><span aria-hidden>{initials(t.assignee.name)}</span></span>}{c !== 'done' && <PriorityTag priority={t.priority} />}<Due task={t} />
                    <Button size="sm" variant={c === 'done' ? 'quiet' : 'secondary'} aria-label={`${nextMove[c].label}: ${t.title}`} onClick={() => move(t, nextMove[c].to)}>{nextMove[c].label}</Button></div>
                </li>)}</ul>{c === 'done' && !allDone && lists.done.length > 12 && <div className="more-row"><Button size="sm" onClick={() => setAllDone(true)}>Show all {lists.done.length}</Button></div>}</>}
          </section>))}</div>
      )}
      <NewTask open={adding} onClose={() => setAdding(false)} />
    </>
  );
}
