import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Button } from '../ui';
import { day } from '../lib/format';
import { niceTicks } from './logic';
import './manage.css';

/** Tracks an element's width so the drawing keeps readable type at every size. */
function useWidth(initial = 640) {
  const ref = useRef<HTMLDivElement>(null); const [w, set] = useState(initial);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const read = () => { if (el.clientWidth) set(el.clientWidth); };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read); ro.observe(el); return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

const H = 216; const TOP = 14; const BOTTOM = 28;
const shortDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** A bar with rounded data end and a square baseline. */
const column = (x: number, y: number, w: number, h: number) => {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
};

export interface TimeChartProps {
  title: string; sub?: ReactNode; points: { date: string; value: number }[];
  /** Column heading in the table view and the word in the readout, such as "Tasks done". */
  measure: string; format: (v: number) => string; axisFormat?: (v: number) => string;
  kind?: 'columns' | 'line'; max?: number; integer?: boolean; empty?: string;
}
/** One daily series. Pointer, touch and arrow keys all read a day; the table holds every value. */
export function TimeChart({ title, sub, points, measure, format, axisFormat = format, kind = 'columns', max, integer, empty = 'Nothing recorded in this period.' }: TimeChartProps) {
  const [box, width] = useWidth(); const [at, setAt] = useState<number | null>(null); const [table, setTable] = useState(false);
  const id = useId(); const n = points.length; const active = at !== null && at < n ? at : null;
  const peak = Math.max(0, ...points.map((p) => p.value));
  const ticks = max ? [0, .25, .5, .75, 1].map((t) => t * max) : niceTicks(peak, 4, integer);
  const top = ticks[ticks.length - 1];
  const left = Math.max(...ticks.map((t) => axisFormat(t).length)) * 7.2 + 12;
  const plotW = Math.max(60, width - left - 6); const plotH = H - TOP - BOTTOM; const band = plotW / Math.max(1, n);
  const cx = (i: number) => left + band * (i + .5); const y = (v: number) => TOP + plotH * (1 - Math.min(v, top) / top);
  const barW = Math.min(24, Math.max(1, band - (band >= 6 ? 2 : 1)));
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(plotW / 74))));
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - r.left) * (width / r.width) - left) / band))));
  };
  const key = (e: KeyboardEvent) => {
    const from = active ?? n - 1;
    const to = e.key === 'ArrowLeft' ? from - 1 : e.key === 'ArrowRight' ? from + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null;
    if (e.key === 'Escape') setAt(null);
    if (to !== null) { e.preventDefault(); setAt(Math.max(0, Math.min(n - 1, to))); }
  };
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${cx(i).toFixed(1)},${y(p.value).toFixed(1)}`).join('');
  const has = n > 0 && peak > 0;
  return (
    <section className="panel chart" aria-labelledby={`${id}t`}>
      <div className="panel__head">
        <div><h2 id={`${id}t`}>{title}</h2>{sub && <p className="chart__sub">{sub}</p>}</div>
        {has && <Button size="sm" variant="quiet" className="no-print" aria-pressed={table} onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show table'}</Button>}
      </div>
      <div className="panel__body" ref={box}>
        {!has ? <p className="chart__empty">{empty}</p> : table ? (
          <div className="chart__table" tabIndex={0} role="region" aria-label={`${title}, table`}>
            <table className="table"><thead><tr><th scope="col">Day</th><th scope="col" className="right">{measure}</th></tr></thead>
              <tbody>{points.map((p) => <tr key={p.date}><td>{day(p.date)}</td><td className="right num">{format(p.value)}</td></tr>)}</tbody></table>
          </div>
        ) : (
          <div className="chart__plot" tabIndex={0} role="group" aria-roledescription="chart" aria-label={`${title}. ${n} days, highest ${format(peak)}. Use the left and right arrow keys to read each day.`}
            onKeyDown={key} onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) setAt((a) => a ?? n - 1); }} onBlur={() => setAt(null)}>
            <svg viewBox={`0 0 ${width} ${H}`} width="100%" height={H} aria-hidden="true" onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
              <rect width={width} height={H} fill="transparent" />
              {ticks.map((t) => <g key={t}><line className={t ? 'chart__grid' : 'chart__base'} x1={left} x2={width - 6} y1={y(t)} y2={y(t)} /><text className="chart__tick" x={left - 8} y={y(t) + 4} textAnchor="end">{axisFormat(t)}</text></g>)}
              {points.map((p, i) => (n - 1 - i) % every === 0 && cx(i) - 24 > 0 && (
                <text key={p.date} className="chart__tick" y={H - 8} x={i === n - 1 && cx(i) + 24 > width ? width - 2 : cx(i)} textAnchor={i === n - 1 && cx(i) + 24 > width ? 'end' : 'middle'}>{shortDay(p.date)}</text>))}
              {kind === 'line' ? <>
                <path className="chart__area" d={`${line}L${cx(n - 1)},${y(0)}L${cx(0)},${y(0)}Z`} />
                {active !== null && <line className="chart__cross" x1={cx(active)} x2={cx(active)} y1={TOP} y2={y(0)} />}
                <path className="chart__line" d={line} />
                <circle className="chart__dot" r={5} cx={cx(active ?? n - 1)} cy={y(points[active ?? n - 1].value)} />
              </> : points.map((p, i) => p.value > 0 && <path key={p.date} className="chart__col" data-dim={active !== null && active !== i ? '' : undefined} d={column(cx(i) - barW / 2, y(p.value), barW, y(0) - y(p.value))} />)}
            </svg>
            {active !== null && <div className="chart__tip" style={cx(active) > width / 2 ? { right: width - cx(active) + 12 } : { left: cx(active) + 12 }}>
              <strong>{format(points[active].value)}</strong><span>{measure}, {day(points[active].date)}</span></div>}
            <span className="sr-only" role="status">{active !== null && `${day(points[active].date)}: ${format(points[active].value)}`}</span>
          </div>
        )}
      </div>
    </section>
  );
}

/** Ranked horizontal bars. Every value is printed, so it is its own table. */
export function BarList({ label, rows, format }: { label: string; rows: { key: string; label: ReactNode; value: number; note?: ReactNode }[]; format: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="barlist" aria-label={label}>
      {rows.map((r) => (
        <li key={r.key}>
          <span className="barlist__label">{r.label}</span><span className="barlist__value num">{format(r.value)}</span>
          <svg className="barlist__bar" height="8" width="100%" aria-hidden="true"><rect className="barlist__track" width="100%" height="8" rx="4" /><rect className="barlist__fill" width={`${(r.value / max) * 100}%`} height="8" rx="4" /></svg>
          {r.note && <span className="barlist__note">{r.note}</span>}
        </li>
      ))}
    </ul>
  );
}
/** A rate inside a table cell: the number, with a small meter beside it. */
export function Rate({ value }: { value: number | null }) {
  if (value === null) return <span className="muted">No data</span>;
  const v = Math.max(0, Math.min(1, value));
  return <span className="rate num"><svg width="56" height="6" aria-hidden="true"><rect className="barlist__track" width="56" height="6" rx="3" /><rect className="barlist__fill" width={56 * v} height="6" rx="3" /></svg>{Math.round(v * 100)}%</span>;
}
