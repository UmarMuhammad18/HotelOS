import { useState } from 'react';
import { Download } from 'lucide-react';
import { Button, Empty, ErrorState, PageHead, Panel, Segmented, Skeleton, Tag, toast } from '../ui';
import { api } from '../lib/api';
import { useProperty, useSend } from '../lib/hooks';
import { day, money, percent } from '../lib/format';
import type { RateSuggestion, Revenue as Data } from '../lib/types';
import { BarList, TimeChart } from './charts';
import { changePercent, changePoints, downloadCsv, fileSlug, toCsv } from './logic';
import { Figures, PeriodSwitch, usePeriod, type Days } from './shared';

const typeLabel = { standard: 'Standard', deluxe: 'Deluxe', suite: 'Suite' };
const sourceLabel = (s: string) => { const t = s.replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); };

export default function Revenue() {
  const [days, setDays] = useState<Days>('30'); const property = useProperty();
  const q = usePeriod<Data>('/revenue', Number(days)); const d = q.data;
  const save = () => d && downloadCsv(`revenue-${fileSlug(property?.name ?? 'hotel')}-${d.days}-days.csv`,
    toCsv([['Date', `Revenue (${d.currency})`, 'Occupancy'], ...d.daily.map((p) => [p.date, (p.revenueMinor / 100).toFixed(2), Number(p.occupancy.toFixed(4))])]));
  return (
    <div className="mg" data-stale={q.isPlaceholderData || undefined}>
      <PageHead title="Revenue" sub={d ? `${property?.name ?? 'Your property'}, last ${d.days} days compared with the ${d.days} before.` : 'Room revenue, occupancy and rates.'}>
        <PeriodSwitch value={days} onChange={setDays} />
        <Button onClick={save} disabled={!d}><Download size={16} />Download CSV</Button>
      </PageHead>
      {q.isPending ? <><Skeleton height={112} /><Skeleton height={280} /><Skeleton height={280} /></>
        : !d ? <Panel><ErrorState error={q.error} retry={() => q.refetch()} /></Panel> : <Report d={d} />}
    </div>
  );
}

function Report({ d }: { d: Data }) {
  const cash = (v: number) => money(v, d.currency, true);
  const compact = (v: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency: d.currency, notation: 'compact', maximumFractionDigits: 1 }).format(v / 100);
  const total = d.bySource.reduce((a, b) => a + b.amountMinor, 0);
  const peak = d.forecast.reduce<Data['forecast'][number] | null>((a, b) => (!a || b.occupancy > a.occupancy ? b : a), null);
  return <>
    <Figures label="Headline figures" items={[
      { label: 'Revenue', value: cash(d.revenueMinor), change: changePercent(d.revenueMinor, d.revenuePreviousMinor, d.days) },
      { label: 'Average daily rate (ADR)', value: cash(d.adrMinor), change: changePercent(d.adrMinor, d.adrPreviousMinor, d.days), note: 'Per room sold' },
      { label: 'RevPAR', value: cash(d.revparMinor), change: changePercent(d.revparMinor, d.revparPreviousMinor, d.days), note: 'Per room available' },
      { label: 'Occupancy', value: percent(d.occupancy), change: changePoints(d.occupancy, d.occupancyPrevious, d.days) },
    ]} />
    <Suggestions d={d} />
    <TimeChart title="Revenue each day" measure="Revenue" points={d.daily.map((p) => ({ date: p.date, value: p.revenueMinor }))} format={cash} axisFormat={compact} />
    <div className="mg-cols">
      <TimeChart title="Occupancy each night" kind="line" max={1} measure="Occupancy" points={d.daily.map((p) => ({ date: p.date, value: p.occupancy }))} format={(v) => percent(v)} />
      <TimeChart title="Occupancy ahead" sub={peak && peak.occupancy > 0 ? `From bookings held today. Fullest night: ${day(peak.date)}, ${percent(peak.occupancy)}.` : 'From bookings held today.'} kind="line" max={1} measure="Occupancy" points={d.forecast.map((p) => ({ date: p.date, value: p.occupancy }))} format={(v) => percent(v)} empty="No future bookings yet." />
    </div>
    <Panel title="Where revenue came from">{d.bySource.length && total ? <BarList label="Revenue by source" format={cash} rows={[...d.bySource].sort((a, b) => b.amountMinor - a.amountMinor).map((s) => ({ key: s.source, label: <>{sourceLabel(s.source)} <span className="muted">{s.amountMinor / total < .01 && s.amountMinor > 0 ? 'under 1%' : percent(s.amountMinor / total)}</span></>, value: s.amountMinor }))} /> : <p className="muted">No revenue recorded in this period.</p>}</Panel>
  </>;
}

function Suggestions({ d }: { d: Data }) {
  const [show, setShow] = useState<'pending' | 'decided'>('pending');
  const act = useSend((v: { id: string; verb: 'accept' | 'dismiss' }) => api<RateSuggestion>(`/revenue/suggestions/${v.id}/${v.verb}`, { method: 'POST' }), ['revenue', 'audit']);
  const decide = (s: RateSuggestion, verb: 'accept' | 'dismiss') => act.mutate({ id: s.id, verb }, {
    onSuccess: () => toast(verb === 'accept' ? `Rate accepted: ${money(s.suggestedMinor, d.currency, true)} for ${typeLabel[s.roomType].toLowerCase()} rooms on ${day(s.date)}` : 'Suggestion dismissed'), onError: toast.error });
  const list = d.suggestions.filter((s) => (s.status === 'pending') === (show === 'pending'));
  return (
    <Panel title="Rate suggestions" action={d.suggestions.some((s) => s.status !== 'pending') && <Segmented label="Show suggestions" value={show} onChange={setShow} options={[{ value: 'pending', label: 'To decide' }, { value: 'decided', label: 'Decided' }]} />}>
      <p className="muted small prose" style={{ marginBottom: 16 }}>Nothing changes until you accept. Accepting sets the rate in HotelOS only, so update your booking system and sales channels as well.</p>
      {!list.length ? <Empty title={show === 'pending' ? 'No rates to review' : 'Nothing decided yet'}>{show === 'pending' ? 'HotelOS suggests a change when demand for a date looks unusually high or low.' : 'Accepted and dismissed suggestions appear here.'}</Empty> :
        <ul className="lines">{list.map((s) => {
          const diff = s.currentMinor ? Math.round((s.suggestedMinor / s.currentMinor - 1) * 100) : 0; const busy = act.isPending && act.variables?.id === s.id;
          return <li key={s.id} className="rate-sug"><div>
            <p><strong>{typeLabel[s.roomType]}, {day(s.date)}</strong></p>
            <p className="rate-sug__price num"><span className="sr-only">From </span><s>{money(s.currentMinor, d.currency, true)}</s><span className="sr-only"> to</span> {money(s.suggestedMinor, d.currency, true)} <span className="muted small">{diff > 0 ? `${diff}% higher` : diff < 0 ? `${-diff}% lower` : 'no change'}</span></p>
            <p className="muted small prose">{s.reason}</p></div>
            {s.status === 'pending' ? <div className="row"><Button size="sm" variant="primary" busy={busy} aria-label={`Accept ${typeLabel[s.roomType].toLowerCase()} rate for ${day(s.date)}`} onClick={() => decide(s, 'accept')}>Accept</Button><Button size="sm" busy={busy} aria-label={`Dismiss ${typeLabel[s.roomType].toLowerCase()} rate for ${day(s.date)}`} onClick={() => decide(s, 'dismiss')}>Dismiss</Button></div>
              : <Tag tone={s.status === 'accepted' ? 'ok' : 'idle'}>{s.status === 'accepted' ? 'Accepted' : 'Dismissed'}</Tag>}
          </li>;
        })}</ul>}
    </Panel>
  );
}
