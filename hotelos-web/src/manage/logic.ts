import type { Portfolio } from '../lib/types';
import { minutes } from '../lib/format';

/* ---------- CSV ---------- */
/** Quotes where needed and defuses values a spreadsheet would run as a formula. */
export function csvCell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (rows: (string | number | null | undefined)[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
export function downloadCsv(filename: string, csv: string) {
  // The byte order mark makes Excel read accents and currency signs correctly.
  const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const fileSlug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export interface CsvRow { line: number; cells: string[] }
/** Reads a CSV for preview. `line` is the 1-based line in the file where the row starts. */
export function parseCsv(text: string): CsvRow[] {
  const src = text.replace(/^\ufeff/, '');
  const rows: CsvRow[] = [];
  // Excel saves ; or tab separated files in many countries.
  const first = src.slice(0, (src + '\n').search(/[\r\n]/)); const separator = [',', ';', '\t'].reduce((a, b) => (first.split(b).length > first.split(a).length ? b : a));
  let cells: string[] = []; let cell = ''; let quoted = false; let line = 1; let start = 1;
  const endRow = () => { cells.push(cell); if (cells.some((c) => c.trim())) rows.push({ line: start, cells: cells.map((c) => c.trim()) }); cells = []; cell = ''; };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else { if (ch === '\n') line++; cell += ch; }
    } else if (ch === '"' && !cell.trim()) { cell = ''; quoted = true; }
    else if (ch === separator) { cells.push(cell); cell = ''; }
    else if (ch === '\n') { endRow(); line++; start = line; }
    else if (ch !== '\r') cell += ch;
  }
  if (cell || cells.length) endRow();
  return rows;
}

/* ---------- Comparisons in words ---------- */
export interface Change { text: string; tone: 'ok' | 'bad' | 'idle' }
const NONE: Change = { text: 'No earlier figures to compare', tone: 'idle' };
const same = (days: number): Change => ({ text: `Same as the previous ${days} days`, tone: 'idle' });
/** Relative change, for totals and money. */
export function changePercent(now: number, before: number | null, days: number): Change {
  if (!before) return NONE;
  const p = Math.round(((now - before) / before) * 100);
  if (!p) return same(days);
  return { text: `${p > 0 ? 'Up' : 'Down'} ${Math.abs(p)}% on the previous ${days} days`, tone: p > 0 ? 'ok' : 'bad' };
}
/** Difference between two rates, in percentage points. */
export function changePoints(now: number | null, before: number | null, days: number): Change {
  if (now === null || before === null) return NONE;
  const p = Math.round(now * 100) - Math.round(before * 100);
  if (!p) return same(days);
  return { text: `${p > 0 ? 'Up' : 'Down'} ${Math.abs(p)} ${Math.abs(p) === 1 ? 'point' : 'points'} on the previous ${days} days`, tone: p > 0 ? 'ok' : 'bad' };
}
/** For durations, where lower is better. */
export function changeMinutes(now: number | null, before: number | null, days: number): Change {
  if (now === null || before === null) return NONE;
  const d = Math.round(now) - Math.round(before);
  if (!d) return same(days);
  return { text: `${minutes(Math.abs(d))} ${d < 0 ? 'faster' : 'slower'} than the previous ${days} days`, tone: d < 0 ? 'ok' : 'bad' };
}

/* ---------- Portfolio ---------- */
export interface Outlier { propertyId: string; name: string; text: string; tone: 'ok' | 'bad' }
type Row = Portfolio['properties'][number];
const mean = (n: number[]) => n.reduce((a, b) => a + b, 0) / n.length;
/** Compares each property with the average of the others and says so when the gap is large enough to act on. */
export function findOutliers(rows: Row[]): Outlier[] {
  if (rows.length < 2) return [];
  const out: (Outlier & { weight: number })[] = [];
  const add = (r: Row, tone: Outlier['tone'], weight: number, text: string) => out.push({ propertyId: r.property.id, name: r.property.name, tone, weight, text });
  const oneCurrency = new Set(rows.map((r) => r.property.currency)).size === 1;
  for (const r of rows) {
    const others = rows.filter((o) => o !== r);
    const occ = Math.round((r.occupancy - mean(others.map((o) => o.occupancy))) * 100);
    if (Math.abs(occ) >= 10) add(r, occ > 0 ? 'ok' : 'bad', Math.abs(occ) / 10, `Occupancy is ${Math.abs(occ)} points ${occ > 0 ? 'above' : 'below'} the other properties.`);
    const share = (o: Row) => (o.activeTasks ? o.overdueTasks / o.activeTasks : 0);
    if (r.overdueTasks >= 3 && share(r) >= mean(others.map(share)) + 0.15) add(r, 'bad', 1 + share(r) * 3, `${r.overdueTasks} of ${r.activeTasks} active tasks are overdue, a larger share than elsewhere.`);
    const med = others.map((o) => o.medianMinutes).filter((m): m is number => m !== null);
    if (r.medianMinutes !== null && med.length) {
      const gap = r.medianMinutes / mean(med) - 1;
      if (Math.abs(gap) >= 0.25 && Math.abs(r.medianMinutes - mean(med)) >= 5) add(r, gap < 0 ? 'ok' : 'bad', Math.abs(gap) * 4, `Tasks take ${minutes(r.medianMinutes)} to resolve, ${gap < 0 ? 'faster' : 'slower'} than ${minutes(mean(med))} elsewhere.`);
    }
    const rev = others.map((o) => o.reviewAverage).filter((m): m is number => m !== null);
    if (r.reviewAverage !== null && rev.length) {
      const gap = r.reviewAverage - mean(rev);
      if (Math.abs(gap) >= 0.3) add(r, gap > 0 ? 'ok' : 'bad', Math.abs(gap) * 4, `Guests rate it ${r.reviewAverage.toFixed(1)} out of 5, against ${mean(rev).toFixed(1)} elsewhere.`);
    }
    if (oneCurrency) {
      const avg = mean(others.map((o) => o.revparMinor));
      const gap = avg ? r.revparMinor / avg - 1 : 0;
      if (Math.abs(gap) >= 0.25) add(r, gap > 0 ? 'ok' : 'bad', Math.abs(gap) * 3, `RevPAR is ${Math.round(Math.abs(gap) * 100)}% ${gap > 0 ? 'above' : 'below'} the other properties.`);
    }
  }
  // Problems first, then the largest gaps.
  return out.sort((a, b) => (a.tone === b.tone ? b.weight - a.weight : a.tone === 'bad' ? -1 : 1)).map(({ weight: _w, ...o }) => o);
}

/* ---------- Chart scale ---------- */
/** Round tick values from 0 that cover `max`. */
export function niceTicks(max: number, target = 4, integer = false): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / target; const pow = 10 ** Math.floor(Math.log10(raw));
  let step = ([1, 2, 2.5, 5, 10].find((m) => m * pow >= raw - 1e-9) ?? 10) * pow;
  if (integer) step = Math.max(1, Math.ceil(step));
  const n = Math.ceil(max / step - 1e-9);
  return Array.from({ length: n + 1 }, (_, i) => Number((i * step).toPrecision(12)));
}
