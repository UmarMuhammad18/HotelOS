import type { Folio, Housekeeping, Room, StaffMember, Stay, Task, TaskStatus } from '../lib/types';
import { roomState, type RoomState } from '../ui';

/* Tasks */
export type Column = 'open' | 'assigned' | 'in_progress' | 'done';
export const columns: Column[] = ['open', 'assigned', 'in_progress', 'done'];
export interface TaskPatch { status?: TaskStatus; priority?: Task['priority']; department?: Task['department']; assigneeId?: string | null; dueAt?: string | null; title?: string; description?: string }

const closed = (s: TaskStatus) => s === 'done' || s === 'cancelled';

/** The change that moves a task to a column. Work that is assigned or under way always has a person on it. */
export function moveTo(task: Pick<Task, 'assignee'>, to: Column, me: string): TaskPatch {
  if (to === 'open') return { status: 'open', assigneeId: null };
  if (to === 'done') return { status: 'done' };
  return { status: to, assigneeId: task.assignee?.id ?? me };
}
/** Choosing or clearing a person also settles the status, as the API does. */
export function assignTo(task: Pick<Task, 'status'>, assigneeId: string | null): TaskPatch {
  if (assigneeId) return task.status === 'open' ? { assigneeId, status: 'assigned' } : { assigneeId };
  return task.status === 'assigned' || task.status === 'in_progress' ? { assigneeId: null, status: 'open' } : { assigneeId: null };
}
/** Predicts the server's answer so the screen can change at once. */
export function applyPatch<T extends Task>(task: T, patch: TaskPatch, staff: Pick<StaffMember, 'id' | 'name'>[] = [], now = new Date().toISOString()): T {
  const { assigneeId, ...rest } = patch;
  const next: T = { ...task, ...rest };
  if (assigneeId !== undefined) next.assignee = assigneeId === null ? null : staff.find((s) => s.id === assigneeId) ?? (task.assignee?.id === assigneeId ? task.assignee : { id: assigneeId, name: 'Assigned' });
  if (next.assignee) next.assignee = { id: next.assignee.id, name: next.assignee.name };
  if (patch.status === 'in_progress') next.startedAt = task.startedAt ?? now;
  if (patch.status) next.completedAt = patch.status === 'done' ? now : null;
  next.overdue = !closed(next.status) && next.dueAt !== null && next.dueAt < now;
  return next;
}
const rank = { emergency: 0, high: 1, normal: 2, low: 3 };
/** Most pressing first: emergencies, then overdue, then priority, then what is due soonest. */
export const byUrgency = (a: Task, b: Task) =>
  Number(b.priority === 'emergency') - Number(a.priority === 'emergency') || Number(b.overdue) - Number(a.overdue) || rank[a.priority] - rank[b.priority]
  || (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9') || a.createdAt.localeCompare(b.createdAt);

/** Merges the active and finished lists; a task that has just moved can be in both. */
export function board(lists: Task[][], keep: (t: Task) => boolean): Record<Column, Task[]> {
  const all = [...new Map(lists.flat().map((t) => [t.id, t])).values()].filter(keep);
  const col = (c: Column) => all.filter((t) => t.status === c);
  return {
    open: col('open').sort(byUrgency), assigned: col('assigned').sort(byUrgency), in_progress: col('in_progress').sort(byUrgency),
    done: col('done').sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? '')),
  };
}
export function matches(t: Task, f: { department?: string; assignee?: string; q?: string }) {
  if (f.department && t.department !== f.department) return false;
  if (f.assignee && t.assignee?.id !== f.assignee) return false;
  const q = f.q?.trim().toLowerCase();
  return !q || [t.title, t.description, t.ref, t.roomNumber && `room ${t.roomNumber}`, t.guestName, t.assignee?.name].some((v) => v?.toLowerCase().includes(q));
}

/* Rooms */
export const housekeepingLabel: Record<Housekeeping, string> = { dirty: 'Needs cleaning', cleaning: 'Being cleaned', clean: 'Clean', inspected: 'Inspected' };
/** The one step a housekeeper is most likely to take next. */
export function nextStep(r: Pick<Room, 'housekeeping' | 'outOfOrder'>): { to: Housekeeping; label: string } | null {
  if (r.outOfOrder) return null;
  if (r.housekeeping === 'dirty') return { to: 'cleaning', label: 'Start cleaning' };
  if (r.housekeeping === 'cleaning') return { to: 'clean', label: 'Mark clean' };
  if (r.housekeeping === 'clean') return { to: 'inspected', label: 'Mark inspected' };
  return null;
}
/** Housekeeping has something to do here, whether or not a guest is staying. */
export const needsWork = (r: Room) => !r.outOfOrder && (r.housekeeping === 'dirty' || r.housekeeping === 'cleaning');
export interface RoomFilter { floor?: string; state?: string; type?: string; arriving?: boolean; todo?: boolean; q?: string }
export const filterRooms = (rooms: Room[], f: RoomFilter) => rooms.filter((r) =>
  (!f.floor || String(r.floor) === f.floor) && (!f.state || roomState(r) === f.state) && (!f.type || r.type === f.type)
  && (!f.arriving || r.arrivingToday) && (!f.todo || needsWork(r)) && (!f.q || r.number.startsWith(f.q.trim()) || !!r.guest?.name.toLowerCase().includes(f.q.trim().toLowerCase())));
export function countStates(rooms: Room[]): Record<RoomState, number> {
  const n: Record<RoomState, number> = { ready: 0, occupied: 0, dirty: 0, cleaning: 0, ooo: 0 };
  rooms.forEach((r) => { n[roomState(r)] += 1; });
  return n;
}
/** Order for a cleaning round: rooms someone is waiting for first, then the ones that need work. */
export function byCleaningNeed(a: Room, b: Room) {
  const need = { dirty: 0, cleaning: 1, clean: 2, inspected: 3 };
  const waiting = (r: Room) => (r.arrivingToday && need[r.housekeeping] < 2 ? 0 : 1);
  return Number(a.outOfOrder) - Number(b.outOfOrder) || waiting(a) - waiting(b) || need[a.housekeeping] - need[b.housekeeping] || a.number.localeCompare(b.number, undefined, { numeric: true });
}
/** Promised to a different guest who arrives today. */
export const keptForOther = (r: Room, stay: Pick<Stay, 'roomId'>) => r.arrivingToday && r.id !== stay.roomId;
/** Rooms a guest can be given now: right type first, their planned room at the front, rooms kept for others last. */
export function roomChoices(rooms: Room[], stay: Pick<Stay, 'roomId' | 'roomType'>) {
  const ready = rooms.filter((r) => roomState(r) === 'ready').sort((a, b) =>
    Number(b.id === stay.roomId) - Number(a.id === stay.roomId) || Number(keptForOther(a, stay)) - Number(keptForOther(b, stay))
    || Number(b.housekeeping === 'inspected') - Number(a.housekeeping === 'inspected') || a.number.localeCompare(b.number, undefined, { numeric: true }));
  return { right: ready.filter((r) => r.type === stay.roomType), other: ready.filter((r) => r.type !== stay.roomType) };
}

/* Dates */
/** Today's calendar date where the hotel is. */
export const today = (tz?: string, now = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
};
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* Bills */
/** Reads an amount typed by a person, "1,240.5" or "£120", into minor units. Null when it is not a positive amount. */
export function minorAmount(text: string): number | null {
  const t = text.trim().replace(/^[^\d.,-]+/, '').replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.');
  if (!/^\d{1,7}(\.\d{0,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100) || null;
}
/** True while the bill leaves out nights because an early check-out was started. */
export function shortened(f: Folio, stay: Pick<Stay, 'status' | 'checkOut'>) {
  const nights = f.lines.filter((l) => l.category === 'room').map((l) => l.date.slice(0, 10)).sort();
  const last = nights.at(-1);
  return stay.status === 'in_house' && !!last && Date.parse(stay.checkOut) - Date.parse(last) > 86_400_000;
}
