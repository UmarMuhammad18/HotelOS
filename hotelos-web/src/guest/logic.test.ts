import { describe, expect, it } from 'vitest';
import type { FolioLine } from '../lib/types';
import { daysUntil, emergencyNumber, folioByDay, greeting, localDate, progress, safePayUrl, telHref } from './logic';

const line = (id: string, date: string, amountMinor: number, category: FolioLine['category'] = 'room'): FolioLine => ({ id, date, amountMinor, category, description: id });
describe('guest logic', () => {
  it('uses the hotel clock, not the phone clock', () => {
    const now = new Date('2026-07-01T23:30:00Z');
    expect(localDate('Europe/London', now)).toBe('2026-07-02'); expect(localDate('America/New_York', now)).toBe('2026-07-01');
    expect(greeting('Europe/London', now)).toBe('Good evening'); expect(greeting('Asia/Tokyo', now)).toBe('Good morning');
  });
  it('counts nights across a clock change', () => expect(daysUntil('2026-03-30', '2026-03-28')).toBe(2));
  it('groups charges by day in order and keeps payments apart', () => {
    const g = folioByDay({ currency: 'GBP', totalMinor: 0, paidMinor: 0, balanceMinor: 0, lines: [line('b', '2026-01-02', 500), line('p', '2026-01-01', -900, 'payment'), line('a', '2026-01-01T20:00:00Z', 100, 'food'), line('c', '2026-01-01', 300)] });
    expect(g.days.map((d) => [d.date, d.totalMinor])).toEqual([['2026-01-01', 400], ['2026-01-02', 500]]); expect(g.payments.map((p) => p.id)).toEqual(['p']);
  });
  it('gives every status plain words', () => { expect(progress({ status: 'open' }).label).toBe('Received'); expect(progress({ status: 'done' }).step).toBe(3); });
  it('only offers an emergency number it is sure of', () => { expect(emergencyNumber('Europe/London')).toBe('999'); expect(emergencyNumber('Asia/Tokyo')).toBeNull(); });
  it('builds safe links', () => { expect(telHref('+44 (0)20 7946 0000')).toBe('tel:+442079460000'); expect(telHref('(020) 7946 0000')).toBe('tel:02079460000'); expect(safePayUrl('javascript:alert(1)')).toBeNull(); expect(safePayUrl('https://pay.example/x')).toBe('https://pay.example/x'); });
});
