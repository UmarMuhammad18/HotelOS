import type { Department, Housekeeping, Priority, RequestKind, Room, TaskStatus } from './types';

export const money = (minor: number, currency = 'GBP') => new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(minor / 100);
export const time = (at: string | number, tz?: string) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', timeZone: tz });
/** Accepts a timestamp or a YYYY-MM-DD calendar date, which is never shifted by timezone. */
export const day = (iso: string, tz?: string) => iso.length === 10
  ? new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
  : new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz });
const dateKey = (at: string | number, tz?: string) => new Date(at).toLocaleDateString('en-GB', { timeZone: tz });
/** "14:05" today, "Tue 4 Mar, 14:05" otherwise. */
export const when = (at: string | number, tz?: string) => dateKey(at, tz) === dateKey(Date.now(), tz) ? time(at, tz) : `${day(new Date(at).toISOString(), tz)}, ${time(at, tz)}`;
const span = (m: number) => m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;
export const ago = (iso: string) => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'just now' : `${span(m)} ago`; };
/** "12 min late" or "due in 25 min". */
export const due = (iso: string) => { const m = Math.round((Date.parse(iso) - Date.now()) / 60000); return m < 0 ? `${span(-m)} late` : m === 0 ? 'due now' : `due in ${span(m)}`; };
/** The same, to start a line with. */
export const dueLine = (iso: string) => { const d = due(iso); return d[0].toUpperCase() + d.slice(1); };
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const hourIn = (tz?: string) => { const h = Number(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', hour12: false, timeZone: tz }).slice(0, 2)); return Number.isFinite(h) ? h % 24 : new Date().getHours(); };
export const greeting = (tz?: string) => { const h = hourIn(tz); return h >= 5 && h < 12 ? 'Good morning' : h >= 12 && h < 18 ? 'Good afternoon' : 'Good evening'; };

export const departments: Department[] = ['front_desk', 'housekeeping', 'maintenance', 'food_beverage', 'concierge', 'guest_relations', 'security', 'spa'];
export const departmentLabel: Record<Department, string> = { front_desk: 'Front desk', housekeeping: 'Housekeeping', maintenance: 'Maintenance', food_beverage: 'Food & beverage', concierge: 'Concierge', guest_relations: 'Guest relations', security: 'Security', spa: 'Spa' };
export const priorityLabel: Record<Priority, string> = { low: 'Low', normal: 'Normal', high: 'High', emergency: 'Emergency' };
export const statusLabel: Record<TaskStatus, string> = { open: 'Open', assigned: 'Assigned', in_progress: 'In progress', done: 'Done', cancelled: 'Cancelled' };
/** The same statuses in words a guest would use. */
export const guestStatusLabel: Record<TaskStatus, string> = { open: 'Received', assigned: 'Someone is on it', in_progress: 'On the way', done: 'Done', cancelled: 'Cancelled' };
export const housekeepingLabel: Record<Housekeeping, string> = { dirty: 'Needs cleaning', cleaning: 'Being cleaned', clean: 'Clean', inspected: 'Inspected' };
export const roomTypeLabel: Record<Room['type'], string> = { standard: 'Standard room', deluxe: 'Deluxe room', suite: 'Suite' };
export const requestLabel: Record<RequestKind, string> = { towels: 'Fresh towels', cleaning: 'Clean my room', maintenance: 'Something is broken', room_service: 'Room service', wake_up: 'Wake-up call', luggage: 'Help with luggage', taxi: 'Book a taxi', late_checkout: 'Late check-out', other: 'Something else' };
