import type { Department, Priority, TaskStatus } from './types';
export const money = (minor: number, currency = 'GBP', whole = false) =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency, ...(whole ? { maximumFractionDigits: 0 } : {}) }).format(minor / 100);
export const percent = (v: number, digits = 0) => new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: digits }).format(v);
export const time = (iso: string, tz?: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', timeZone: tz });
/** Accepts a timestamp or a YYYY-MM-DD calendar date (never shifted by timezone). */
export const day = (iso: string, tz?: string) => iso.length === 10
  ? new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
  : new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz });
export const ago = (iso: string) => {
  // Non-breaking spaces keep "12 h ago" on one line in narrow columns.
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return 'just now'; if (m < 60) return `${m}\u00a0min\u00a0ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h}\u00a0h\u00a0ago`;
  const d = Math.round(h / 24); return d < 14 ? `${d}\u00a0d\u00a0ago` : `on ${new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d > 300 ? { year: 'numeric' } : {}) })}`;
};
export const minutes = (m: number | null) => m === null ? 'No data' : m < 90 ? `${Math.round(m)} min` : `${(m / 60).toFixed(1)} h`;
export const departmentLabel: Record<Department, string> = { front_desk: 'Front desk', housekeeping: 'Housekeeping', maintenance: 'Maintenance', food_beverage: 'Food & beverage', concierge: 'Concierge', guest_relations: 'Guest relations', security: 'Security', spa: 'Spa' };
export const priorityLabel: Record<Priority, string> = { low: 'Low', normal: 'Normal', high: 'High', emergency: 'Emergency' };
export const statusLabel: Record<TaskStatus, string> = { open: 'Open', assigned: 'Assigned', in_progress: 'In progress', done: 'Done', cancelled: 'Cancelled' };
