import { useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { Button, Empty, ErrorState, PageHead, Panel, Skeleton } from '../ui';
import { useProperty } from '../lib/hooks';
import { departmentLabel, minutes, percent } from '../lib/format';
import type { Insights as Data } from '../lib/types';
import { BarList, Rate, TimeChart } from './charts';
import { changeMinutes, changePercent, changePoints, downloadCsv, fileSlug, toCsv } from './logic';
import { Figures, PeriodSwitch, usePeriod, type Days } from './shared';

const num = (n: number) => n.toLocaleString();
/** Long format, one measure per row, so it pivots cleanly in a spreadsheet. */
export function insightsCsv(d: Data) {
  return toCsv([
    ['Section', 'Item', 'Measure', 'Value'],
    ['Summary', 'All departments', 'Tasks done', d.tasksDone], ['Summary', 'All departments', 'Tasks done, previous period', d.tasksDonePrevious],
    ['Summary', 'All departments', 'Median minutes to resolve', d.medianMinutes], ['Summary', 'All departments', 'Median minutes to resolve, previous period', d.medianMinutesPrevious],
    ['Summary', 'All departments', 'On-time rate', d.onTimeRate], ['Summary', 'All departments', 'On-time rate, previous period', d.onTimeRatePrevious],
    ['Summary', 'All departments', 'Repeat issues caught', d.repeatIssuesCaught], ['Summary', 'All departments', 'Emergencies', d.emergencies],
    ['Summary', 'All departments', 'Median minutes to resolve an emergency', d.emergencyMedianMinutes], ['Summary', 'All departments', 'Requests routed automatically', d.routedAutomatically],
    ['Summary', 'All departments', 'Estimated hours saved', d.estimatedHoursSaved], ['Summary', 'All departments', 'How hours saved is worked out', d.hoursSavedMethod],
    ...d.byDepartment.flatMap((b) => [['Department', departmentLabel[b.department], 'Tasks done', b.done], ['Department', departmentLabel[b.department], 'Active tasks', b.active],
      ['Department', departmentLabel[b.department], 'Median minutes to resolve', b.medianMinutes], ['Department', departmentLabel[b.department], 'On-time rate', b.onTimeRate]]),
    ...d.topIssues.map((i) => ['Issue', i.label, 'Tasks', i.count]),
    ...d.problemRooms.map((r) => ['Room', r.roomNumber, 'Issues', r.count]),
    ...d.daily.map((p) => ['Day', p.date, 'Tasks done', p.value]),
  ]);
}

export default function Insights() {
  const [days, setDays] = useState<Days>('30'); const property = useProperty();
  const q = usePeriod<Data>('/insights', Number(days)); const d = q.data;
  // Reports print on white paper, whatever the screen is set to.
  useEffect(() => {
    const root = document.documentElement; let was: string | undefined;
    const before = () => { was = root.dataset.theme; delete root.dataset.theme; }; const after = () => { if (was) root.dataset.theme = was; };
    window.addEventListener('beforeprint', before); window.addEventListener('afterprint', after);
    return () => { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after); };
  }, []);
  const save = () => d && downloadCsv(`insights-${fileSlug(property?.name ?? 'hotel')}-${d.days}-days.csv`, insightsCsv(d));
  return (
    <div className="mg" data-stale={q.isPlaceholderData || undefined}>
      <PageHead title="Insights" sub={d ? `${property?.name ?? 'Your property'}, last ${d.days} days compared with the ${d.days} before.` : 'How well requests are being handled.'}>
        <PeriodSwitch value={days} onChange={setDays} />
        <Button onClick={save} disabled={!d}><Download size={16} />Download CSV</Button>
        <Button onClick={() => window.print()} disabled={!d}><Printer size={16} />Print</Button>
      </PageHead>
      {q.isPending ? <><Skeleton height={112} /><Skeleton height={280} /><Skeleton height={220} /></>
        : !d ? <Panel><ErrorState error={q.error} retry={() => q.refetch()} /></Panel>
        : !d.tasksDone && !d.tasksDonePrevious && !d.byDepartment.some((b) => b.active) ? <Panel><Empty title="No finished tasks yet">Insights fill in as your team completes tasks. Come back after the first few shifts.</Empty></Panel>
        : <Report d={d} />}
    </div>
  );
}

function Report({ d }: { d: Data }) {
  return <>
    <Figures label="Headline figures" items={[
      { label: 'Tasks done', value: num(d.tasksDone), change: { ...changePercent(d.tasksDone, d.tasksDonePrevious, d.days), tone: 'idle' } },
      { label: 'Median time to resolve', value: minutes(d.medianMinutes), change: changeMinutes(d.medianMinutes, d.medianMinutesPrevious, d.days) },
      { label: 'Finished on time', value: d.onTimeRate === null ? 'No data' : percent(d.onTimeRate), change: changePoints(d.onTimeRate, d.onTimeRatePrevious, d.days) },
      { label: 'Repeat issues caught', value: num(d.repeatIssuesCaught), note: 'Rooms flagged for the same problem more than once' },
      { label: 'Emergencies', value: num(d.emergencies), note: d.emergencies ? `Resolved in ${minutes(d.emergencyMedianMinutes)}, median` : 'None in this period' },
    ]} />
    <section className="panel" aria-labelledby="saved"><div className="panel__body saved" style={{ paddingTop: 16 }}>
      <p className="saved__num">{num(Math.round(d.estimatedHoursSaved))}<small>hours saved, estimated</small></p>
      <div className="stack prose" style={{ gap: 6 }}><h2 id="saved">How we work this out</h2><p>{d.hoursSavedMethod}</p>
        <p className="muted small">{num(d.routedAutomatically)} {d.routedAutomatically === 1 ? 'request was' : 'requests were'} sent to the right department without anyone passing them on. This is an estimate, not a payroll figure.</p></div>
    </div></section>
    <TimeChart title="Tasks done each day" measure="Tasks done" points={d.daily} format={num} integer />
    <Panel title="By department">
      <div className="table-wrap" style={{ margin: '0 -16px -16px' }}><table className="table table--cards">
        <thead><tr><th scope="col">Department</th><th scope="col" className="right">Done</th><th scope="col" className="right">Active now</th><th scope="col" className="right">Median time</th><th scope="col">On time</th></tr></thead>
        <tbody>{[...d.byDepartment].sort((a, b) => b.done - a.done).map((b) => (
          <tr key={b.department}><td className="prop-name">{departmentLabel[b.department]}</td><td data-label="Done" className="right num">{num(b.done)}</td><td data-label="Active now" className="right num">{num(b.active)}</td><td data-label="Median time" className="right num">{minutes(b.medianMinutes)}</td><td data-label="On time"><Rate value={b.onTimeRate} /></td></tr>))}</tbody>
      </table></div>
    </Panel>
    <div className="mg-cols">
      <Panel title="Most common issues">{d.topIssues.length ? <BarList label="Most common issues" format={num} rows={d.topIssues.map((i) => ({ key: i.label, label: i.label, value: i.count }))} /> : <p className="muted">No issues recorded in this period.</p>}</Panel>
      <Panel title="Rooms with the most problems">{d.problemRooms.length ? <BarList label="Rooms with the most problems" format={num} rows={d.problemRooms.map((r) => ({ key: r.roomNumber, label: `Room ${r.roomNumber}`, value: r.count, note: `Latest: ${r.lastIssue}` }))} /> : <p className="muted">No room stands out in this period.</p>}</Panel>
    </div>
  </>;
}
