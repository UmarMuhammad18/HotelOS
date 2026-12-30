import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Download } from 'lucide-react';
import { Button, Empty, ErrorState, PageHead, Panel, Skeleton, Tag } from '../ui';
import { selectProperty } from '../lib/hooks';
import { minutes, money, percent } from '../lib/format';
import type { Portfolio as Data } from '../lib/types';
import { Rate } from './charts';
import { downloadCsv, findOutliers, toCsv } from './logic';
import { Figures, PeriodSwitch, usePeriod, type Days } from './shared';

export default function Portfolio() {
  const [days, setDays] = useState<Days>('30'); const nav = useNavigate();
  const q = usePeriod<Data>('/portfolio', Number(days)); const d = q.data;
  const open = (id: string) => { selectProperty(id); nav('/app'); };
  const save = () => d && downloadCsv(`portfolio-${d.days}-days.csv`, toCsv([
    ['Property', 'City', 'Rooms', 'Occupancy', 'Currency', 'RevPAR', 'Revenue', 'Active tasks', 'Overdue tasks', 'Median minutes to resolve', 'Review average'],
    ...d.properties.map((r) => [r.property.name, r.property.city, r.property.roomCount, Number(r.occupancy.toFixed(4)), r.property.currency, (r.revparMinor / 100).toFixed(2), (r.revenueMinor / 100).toFixed(2), r.activeTasks, r.overdueTasks, r.medianMinutes, r.reviewAverage])]));
  return (
    <div className="mg" data-stale={q.isPlaceholderData || undefined}>
      <PageHead title="Portfolio" sub={d ? `${d.properties.length} ${d.properties.length === 1 ? 'property' : 'properties'}, last ${d.days} days.` : 'Every property side by side.'}>
        <PeriodSwitch value={days} onChange={setDays} />
        <Button onClick={save} disabled={!d}><Download size={16} />Download CSV</Button>
      </PageHead>
      {q.isPending ? <><Skeleton height={112} /><Skeleton height={300} /></>
        : !d ? <Panel><ErrorState error={q.error} retry={() => q.refetch()} /></Panel>
        : !d.properties.length ? <Panel><Empty title="No properties yet">Properties in your organisation appear here once they are set up.</Empty></Panel>
        : <Compare d={d} open={open} />}
    </div>
  );
}

function Compare({ d, open }: { d: Data; open: (id: string) => void }) {
  const rooms = d.properties.reduce((a, r) => a + r.property.roomCount, 0); const notes = findOutliers(d.properties);
  const sum = (k: 'revenueMinor' | 'activeTasks' | 'overdueTasks') => d.properties.reduce((a, r) => a + r[k], 0);
  const oneCurrency = d.properties.every((r) => r.property.currency === d.currency);
  return <>
    <Figures label="Whole group" items={[
      { label: 'Occupancy across the group', value: rooms ? percent(d.properties.reduce((a, r) => a + r.occupancy * r.property.roomCount, 0) / rooms) : 'No data', note: `${rooms} rooms` },
      ...(oneCurrency ? [{ label: 'Revenue', value: money(sum('revenueMinor'), d.currency, true) }] : []),
      { label: 'Active tasks', value: sum('activeTasks').toLocaleString(), note: 'Right now' },
      { label: 'Overdue tasks', value: sum('overdueTasks').toLocaleString(), note: 'Right now' },
    ]} />
    <Panel title="What stands out">{notes.length ? <ul className="lines">{notes.map((n, i) => <li key={i} className="row"><Tag tone={n.tone}>{n.tone === 'bad' ? 'Needs a look' : 'Doing well'}</Tag><p style={{ flex: '1 1 240px' }}><strong>{n.name}.</strong> {n.text}</p></li>)}</ul>
      : <p className="muted">{d.properties.length > 1 ? 'No property is far from the others on occupancy, overdue tasks, speed or reviews.' : 'Comparisons appear when you have two or more properties.'}</p>}</Panel>
    <Panel title="Side by side"><div className="table-wrap" style={{ margin: '0 -16px -16px' }}><table className="table table--cards">
      <thead><tr><th scope="col">Property</th><th scope="col">Occupancy</th><th scope="col" className="right">RevPAR</th><th scope="col" className="right">Revenue</th><th scope="col" className="right">Active tasks</th><th scope="col" className="right">Overdue</th><th scope="col" className="right">Median time</th><th scope="col" className="right">Reviews</th><th scope="col"><span className="sr-only">Open property</span></th></tr></thead>
      <tbody>{d.properties.map((r) => <tr key={r.property.id}>
        <td><span><span className="prop-name">{r.property.name}</span><br /><span className="muted small">{r.property.city}, {r.property.roomCount} rooms</span></span></td>
        <td data-label="Occupancy"><Rate value={r.occupancy} /></td><td data-label="RevPAR" className="right num">{money(r.revparMinor, r.property.currency, true)}</td><td data-label="Revenue" className="right num">{money(r.revenueMinor, r.property.currency, true)}</td>
        <td data-label="Active tasks" className="right num">{r.activeTasks}</td><td data-label="Overdue" className="right num">{r.overdueTasks}</td><td data-label="Median time" className="right num">{minutes(r.medianMinutes)}</td><td data-label="Reviews" className="right num">{r.reviewAverage === null ? 'No reviews' : `${r.reviewAverage.toFixed(1)} of 5`}</td>
        <td className="right"><Button size="sm" onClick={() => open(r.property.id)}>Open<span className="sr-only"> {r.property.name}</span></Button></td></tr>)}</tbody>
    </table></div></Panel>
  </>;
}
