import { CircleAlert, Clock } from 'lucide-react';
import type React from 'react';
import type { ReactNode } from 'react';
import { ago, departmentLabel, minutes, priorityLabel, statusLabel, time } from '../lib/format';
import { useApi, useProperty } from '../lib/hooks';
import type { Department, GuestSummary, Room, StaffMember, Task } from '../lib/types';
import { Tag, type Tone } from '../ui';
import { useSheets } from './sheets';
import './staff.css';

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((w) => w[0]).filter((_, i, a) => i === 0 || i === a.length - 1).join('').toUpperCase();
export const typeLabel: Record<Room['type'], string> = { standard: 'Standard', deluxe: 'Deluxe', suite: 'Suite' };
export const departments = Object.keys(departmentLabel) as Department[];
export const sourceLabel: Record<Task['source'], string> = { guest: 'Asked for by the guest', staff: 'Logged by the team', ai: 'Created from a guest message', predicted: 'Suggested by HotelOS', system: 'Created automatically' };
export const statusTone: Record<Task['status'], Tone> = { open: 'warn', assigned: 'info', in_progress: 'brand', done: 'ok', cancelled: 'idle' };

export function PriorityTag({ priority }: { priority: Task['priority'] }) {
  if (priority === 'normal' || priority === 'low') return null;
  return <Tag tone={priority === 'emergency' ? 'bad' : 'warn'}>{priority === 'emergency' && <CircleAlert size={13} aria-hidden />}{priorityLabel[priority]}</Tag>;
}
export function dueText(t: Task, tz?: string, now = Date.now()): { text: string; late: boolean } | null {
  if (t.status === 'done') return t.completedAt ? { text: `Done ${ago(t.completedAt)}`, late: false } : null;
  if (t.status === 'cancelled' || !t.dueAt) return null;
  const mins = Math.round((Date.parse(t.dueAt) - now) / 60000);
  if (mins < 0) return { text: `${minutes(-mins)} late`, late: true };
  return { text: mins < 90 ? `Due in ${minutes(Math.max(mins, 1))}` : `Due ${time(t.dueAt, tz)}`, late: false };
}
export function Due({ task }: { task: Task }) {
  const d = dueText(task, useProperty()?.timezone);
  return d && <span className="due" data-late={d.late || undefined}>{d.late && <Clock size={13} aria-hidden />}{d.text}</span>;
}
export const place = (t: Pick<Task, 'roomNumber'>) => (t.roomNumber ? `Room ${t.roomNumber}` : 'No room');

export function TaskRow({ task, action, onOpen }: { task: Task; action?: ReactNode; onOpen?: () => void }) {
  const { openTask } = useSheets();
  return (
    <li className="row" data-alarm={task.priority === 'emergency' && task.status !== 'done' ? '' : undefined}>
      <span className="row__key" data-none={!task.roomNumber || undefined}>{task.roomNumber ?? '–'}</span>
      <button type="button" className="row__main" onClick={() => { onOpen?.(); openTask(task.id); }}>
        <b>{task.title}</b>
        <span className="row__meta"><span>{departmentLabel[task.department]}</span><span>{task.assignee?.name ?? (task.status === 'open' ? 'No one on it' : statusLabel[task.status])}</span><Due task={task} /></span>
      </button>
      <PriorityTag priority={task.priority} />
      {action}
    </li>
  );
}

export function RoomSelect({ value, onChange, empty = 'No room', ...rest }: { value: string; onChange: (id: string) => void; empty?: string }) {
  const rooms = useApi<Room[]>('/rooms');
  const list = [...(rooms.data ?? [])].sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
  return <select {...rest} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
    <option value="">{rooms.isPending ? 'Loading rooms…' : empty}</option>
    {[...new Set(list.map((r) => r.floor))].map((f) => <optgroup key={f} label={`Floor ${f}`}>{list.filter((r) => r.floor === f).map((r) => <option key={r.id} value={r.id}>{r.number}{r.guest ? `, ${r.guest.name}` : ''}</option>)}</optgroup>)}
  </select>;
}
/** Lets a floor fill the board's width without giving short floors wider keys. */
export const rackCols = (rooms: Room[]) => ({ '--cols': Math.max(6, ...[...rooms.reduce((m, r) => m.set(r.floor, (m.get(r.floor) ?? 0) + 1), new Map<number, number>()).values()]) }) as React.CSSProperties;
export function DepartmentOptions() { return <>{departments.map((d) => <option key={d} value={d}>{departmentLabel[d]}</option>)}</>; }
export function StaffSelect({ value, onChange, department, ...rest }: { value: string; onChange: (id: string) => void; department?: Department }) {
  const staff = useApi<StaffMember[]>('/staff');
  const list = [...(staff.data ?? [])].sort((a, b) => Number(b.department === department) - Number(a.department === department) || a.openTasks - b.openTasks || a.name.localeCompare(b.name));
  const option = (m: StaffMember) => <option key={m.id} value={m.id}>{m.name}{m.department ? `, ${departmentLabel[m.department].toLowerCase()}` : ''} ({m.openTasks} open)</option>;
  return <select {...rest} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
    <option value="">{staff.isPending ? 'Loading people…' : 'No one yet'}</option>
    <optgroup label="On shift">{list.filter((m) => m.onShift).map(option)}</optgroup>
    <optgroup label="Off shift">{list.filter((m) => !m.onShift).map(option)}</optgroup>
  </select>;
}
export function GuestName({ guest }: { guest: Pick<GuestSummary, 'name' | 'vip'> }) {
  return <>{guest.name}{guest.vip && <Tag tone="brand">VIP</Tag>}</>;
}
