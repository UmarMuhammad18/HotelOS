import { useMemo } from 'react';
import { api } from './api';
import { housekeepingLabel, statusLabel } from './format';
import { ChangeQueue, type Change, type Remote } from './queue';
import { queryClient } from './query';
import { sessionStore } from './session';
import { readJson, writeJson } from './storage';
import { createStore } from './store';
import type { Housekeeping, Room, Task, TaskStatus } from './types';

const KEY = 'hotelos.changes';
export const changesStore = createStore<Change[]>([]);
export const conflictHandler: { current: (c: Change) => void } = { current: () => {} };

/** A finished task is finished whoever did it; before that, who has it matters. */
const taskState = (t: Pick<Task, 'status' | 'assignee'>) => t.status === 'done' || t.status === 'cancelled' ? t.status : `${t.status}:${t.assignee?.id ?? ''}`;
const describeTask = (t: Task) => t.status === 'done' ? 'It has already been finished.'
  : t.status === 'cancelled' ? 'It has been cancelled.'
    : t.assignee ? `It is now ${statusLabel[t.status].toLowerCase()} with ${t.assignee.name}.` : `It is now ${statusLabel[t.status].toLowerCase()} and nobody has it.`;

const pathOf = (c: Pick<Change, 'entity' | 'entityId'>) => `/${c.entity}s/${encodeURIComponent(c.entityId)}`;
export const queue = new ChangeQueue({
  load: () => readJson<Change[]>(KEY),
  save: (items) => writeJson(KEY, items.length ? items : null),
  send: (c) => api(pathOf(c), { method: 'PATCH', body: c.body, query: { propertyId: c.propertyId } }),
  current: async (c): Promise<Remote> => {
    if (c.entity === 'task') { const t = await api<Task>(pathOf(c), { query: { propertyId: c.propertyId } }); return { state: taskState(t), describe: describeTask(t) }; }
    const r = await api<Room>(pathOf(c), { query: { propertyId: c.propertyId } });
    return { state: r.housekeeping, describe: `It is now marked ${housekeepingLabel[r.housekeeping].toLowerCase()}.` };
  },
  applied: (c, result) => {
    if (result) mergeIntoCache(c.entity, result as Task | Room);
    (c.entity === 'task' ? ['tasks', 'rooms', 'overview'] : ['rooms', 'overview']).forEach((r) => void queryClient.invalidateQueries({ queryKey: [r] }));
  },
  conflicted: (c) => conflictHandler.current(c),
  changed: (items) => changesStore.set(items),
});

/** Puts a fresh task or room into every list and detail already on screen, so nothing flickers back while it refetches. */
export function mergeIntoCache(entity: 'task' | 'room', fresh: Task | Room) {
  queryClient.setQueriesData<unknown>({ queryKey: [`${entity}s`] }, (old: unknown) => {
    if (Array.isArray(old)) return old.map((x: { id: string }) => x.id === fresh.id ? { ...x, ...fresh } : x);
    if (old && typeof old === 'object' && (old as { id?: string }).id === fresh.id) return { ...old, ...fresh };
    return old;
  });
}

export function applyToTask<T extends Task>(task: T, changes: Change[]): T {
  let t = task;
  for (const c of changes) {
    if (c.entity !== 'task' || c.entityId !== task.id || c.conflict) continue;
    const b = c.body as { status?: TaskStatus };
    t = { ...t, status: b.status ?? t.status, overdue: b.status === 'done' ? false : t.overdue };
    if (c.assignee !== undefined) t = { ...t, assignee: c.assignee };
  }
  return t;
}
export function applyToRoom<T extends Room>(room: T, changes: Change[]): T {
  let r = room;
  for (const c of changes) if (c.entity === 'room' && c.entityId === room.id && !c.conflict) r = { ...r, housekeeping: c.body.housekeeping as Housekeeping };
  return r;
}
export function useWithChanges<T extends Task | Room>(entity: 'task' | 'room', list: T[] | undefined): T[] | undefined {
  const changes = changesStore.use();
  return useMemo(() => !list || !changes.length ? list
    : list.map((x) => (entity === 'task' ? applyToTask(x as Task, changes) : applyToRoom(x as Room, changes)) as T), [entity, list, changes]);
}

function submit(c: Parameters<ChangeQueue['add']>[0]) { const added = queue.add(c); void queue.flush(); return added; }

/** Changes a task's status. Returns a function that undoes it, wherever the change has got to by then. */
export function changeTask(task: Task, status: TaskStatus, action: string) {
  const s = sessionStore.get(); if (!s) return () => {};
  // Starting someone else's task takes it over. Finishing or cancelling it leaves the credit where it was.
  const claim = status === 'in_progress' ? task.assignee?.id !== s.user.id : status === 'done' && !task.assignee;
  const after: Pick<Task, 'status' | 'assignee'> = { status, assignee: claim ? { id: s.user.id, name: s.user.name } : task.assignee };
  const base = { userId: s.user.id, propertyId: task.propertyId, entity: 'task' as const, entityId: task.id, label: task.roomNumber ? `${task.title}, room ${task.roomNumber}` : task.title };
  const sent = submit({ ...base, action, body: { status, ...(claim ? { assigneeId: s.user.id } : {}) }, assignee: after.assignee, from: taskState(task), to: taskState(after) });
  return () => {
    if (queue.cancel(sent.id)) return;
    submit({ ...base, action: `Undo: ${action.toLowerCase()}`, body: { status: task.status, ...(claim ? { assigneeId: task.assignee?.id ?? null } : {}) }, assignee: task.assignee, from: taskState(after), to: taskState(task) });
  };
}
export function changeRoom(room: Room, housekeeping: Housekeeping) {
  const s = sessionStore.get(); if (!s) return () => {};
  const base = { userId: s.user.id, propertyId: room.propertyId, entity: 'room' as const, entityId: room.id, label: `Room ${room.number}` };
  const send = (from: Housekeeping, to: Housekeeping) => submit({ ...base, action: `Mark ${housekeepingLabel[to].toLowerCase()}`, body: { housekeeping: to }, from, to });
  const sent = send(room.housekeeping, housekeeping);
  return () => { if (!queue.cancel(sent.id)) send(housekeeping, room.housekeeping); };
}
