import type { Folio, FolioLine, GuestHome, RequestKind, Task } from '../lib/types';

/** Today's calendar date where the hotel is, not where the phone thinks it is. */
export const localDate = (tz: string, now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
export function greeting(tz: string, now = new Date()) {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(now));
  return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}
export const daysUntil = (date: string, today: string) => Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);

export type Step = 0 | 1 | 2 | 3;
/** What a guest needs to know about a request, without staff vocabulary. */
export function progress(t: Pick<Task, 'status'>): { step: Step; label: string; detail: string } {
  switch (t.status) {
    case 'open': return { step: 0, label: 'Received', detail: 'The team has your request.' };
    case 'assigned': return { step: 1, label: 'Someone has it', detail: 'A member of the team will be with you.' };
    case 'in_progress': return { step: 2, label: 'Under way', detail: 'We are working on this now.' };
    case 'done': return { step: 3, label: 'Done', detail: 'If something is not right, send us a message.' };
    case 'cancelled': return { step: 3, label: 'Cancelled', detail: 'Send us a message if you still need this.' };
  }
}
export const isActive = (t: Pick<Task, 'status'>) => t.status !== 'done' && t.status !== 'cancelled';

export interface Kind { kind: RequestKind; label: string; hint: string; ask: string; needsTime?: boolean; needsDetails?: boolean; timeLabel?: string }
export const KINDS: Kind[] = [
  { kind: 'towels', label: 'Fresh towels', hint: 'Towels, pillows, toiletries', ask: 'What do you need, and how many?' },
  { kind: 'cleaning', label: 'Clean my room', hint: 'Full clean or a quick tidy', ask: 'Anything we should know?' },
  { kind: 'room_service', label: 'Room service', hint: 'Food and drink to your room', ask: 'What would you like? Include any allergies.', needsDetails: true },
  { kind: 'maintenance', label: 'Something is broken', hint: 'Heating, shower, lights, TV', ask: 'What is wrong, and where?', needsDetails: true },
  { kind: 'wake_up', label: 'Wake-up call', hint: 'We ring your room', ask: 'Anything we should know?', needsTime: true, timeLabel: 'Wake me at' },
  { kind: 'luggage', label: 'Help with luggage', hint: 'Collect, store or bring up', ask: 'How many bags, and where to?' },
  { kind: 'taxi', label: 'Book a taxi', hint: 'From the front door', ask: 'Where are you going, and how many people?', needsTime: true, needsDetails: true, timeLabel: 'Leave at' },
  { kind: 'late_checkout', label: 'Leave later', hint: 'Ask for a later check-out', ask: 'Anything we should know?', needsTime: true, timeLabel: 'Leave my room at' },
  { kind: 'other', label: 'Something else', hint: 'Tell us in your own words', ask: 'What can we do for you?', needsDetails: true },
];

export interface FolioDay { date: string; lines: FolioLine[]; totalMinor: number }
/** Charges by calendar day, oldest first. Payments are listed on their own because they settle the whole bill. */
export function folioByDay(f: Folio): { days: FolioDay[]; payments: FolioLine[] } {
  const days = new Map<string, FolioLine[]>();
  for (const l of f.lines) if (l.category !== 'payment') { const d = l.date.slice(0, 10); days.set(d, [...(days.get(d) ?? []), l]); }
  return {
    days: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, lines]) => ({ date, lines, totalMinor: lines.reduce((a, l) => a + l.amountMinor, 0) })),
    payments: f.lines.filter((l) => l.category === 'payment').sort((a, b) => a.date.localeCompare(b.date)),
  };
}

/** The public emergency number, only where we are sure of it. */
export function emergencyNumber(tz: string): string | null {
  if (/^Europe\/(London|Belfast|Jersey|Guernsey|Isle_of_Man)$/.test(tz)) return '999';
  return /^Europe\/(Paris|Berlin|Madrid|Rome|Amsterdam|Brussels|Dublin|Lisbon|Vienna|Copenhagen|Stockholm|Helsinki|Prague|Warsaw|Athens|Budapest)$/.test(tz) ? '112' : null;
}
export const telHref = (phone: string) => `tel:${phone.replace(/^(\s*\+.*?)\(0\)/, '$1').replace(/[^\d+]/g, '')}`;
/** Only leave the site for a real web address. */
export const safePayUrl = (url: string) => { try { return /^https?:$/.test(new URL(url, window.location.origin).protocol) ? url : null; } catch { return null; } };
export const canUseStay = (h: GuestHome) => h.stay.status === 'in_house';
