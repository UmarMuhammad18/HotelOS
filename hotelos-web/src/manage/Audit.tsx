import { useMemo, useState } from 'react';
import { Button, Empty, ErrorState, Field, PageHead, Panel, Skeleton } from '../ui';
import { useProperty } from '../lib/hooks';
import { day, time } from '../lib/format';
import type { AuditEntry } from '../lib/types';
import { useKept } from './shared';

const phrases: Record<string, string> = {
  'rate.accepted': 'Accepted rate for', 'rate.dismissed': 'Dismissed rate for', 'review.replied': 'Replied to', 'review.reply_changed': 'Changed reply to', 'property.updated': 'Updated property',
  'team.added': 'Added to team', 'team.updated': 'Changed access for', 'team.deactivated': 'Deactivated', 'password.changed': 'Changed password for', 'key.created': 'Created API key', 'key.deleted': 'Revoked API key',
  'import.rooms': 'Imported rooms into', 'import.reservations': 'Imported reservations into', 'guest.updated': 'Updated', 'guest.exported': 'Exported data for', 'guest.anonymised': 'Removed personal data for',
  'room.closed': 'Took out of order', 'room.reopened': 'Put back in use', 'stay.checked_out_unpaid': 'Checked out with a balance due on', 'payment.received': 'Received payment for', 'payment.recorded': 'Took a payment for', 'password.reset': 'Reset the password for',
  'reservation.created': 'Added reservation', 'reservation.updated': 'Updated reservation', 'demo.reset': 'Reset',
};
/** Known actions read as a sentence with their target. New ones fall back to their own words. */
export const actionLabel = (a: string) => { if (phrases[a]) return phrases[a]; const t = a.replace(/[._]+/g, ' ').trim(); return t.charAt(0).toUpperCase() + t.slice(1); };

/** Calendar dates in a target read like dates everywhere else. */
const readable = (t: string) => t.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (d) => day(d));

export default function Audit() {
  const [limit, setLimit] = useState(100); const [find, setFind] = useState(''); const [action, setAction] = useState(''); const [who, setWho] = useState('');
  const tz = useProperty()?.timezone; const q = useKept<AuditEntry[]>('/audit', { limit }); const all = q.data ?? [];
  const actions = useMemo(() => [...new Set(all.map((e) => e.action))].sort(), [all]); const people = useMemo(() => [...new Set(all.map((e) => e.actor))].sort(), [all]);
  const text = find.trim().toLowerCase();
  const list = all.filter((e) => (!action || e.action === action) && (!who || e.actor === who) && (!text || `${e.actor} ${actionLabel(e.action)} ${e.target} ${e.detail ?? ''}`.toLowerCase().includes(text)));
  const groups: [string, AuditEntry[]][] = [];
  for (const e of list) { const d = day(e.createdAt, tz); if (groups.at(-1)?.[0] === d) groups.at(-1)![1].push(e); else groups.push([d, [e]]); }
  const clear = () => { setFind(''); setAction(''); setWho(''); };
  return (
    <div className="mg">
      <PageHead title="Activity log" sub="Who changed what, and when. Entries can't be edited." />
      {q.isPending && !q.data ? <Skeleton height={44} count={8} /> : !q.data ? <Panel><ErrorState error={q.error} retry={() => q.refetch()} /></Panel> : <>
        <div className="filters">
          <Field label="Search"><input type="search" value={find} placeholder="Person, room, setting" onChange={(e) => setFind(e.target.value)} /></Field>
          <Field label="Action"><select value={action} onChange={(e) => setAction(e.target.value)}><option value="">All actions</option>{actions.map((a) => <option key={a} value={a}>{actionLabel(a)}</option>)}</select></Field>
          <Field label="Person"><select value={who} onChange={(e) => setWho(e.target.value)}><option value="">Everyone</option>{people.map((a) => <option key={a}>{a}</option>)}</select></Field>
        </div>
        <Panel>{!list.length ? <Empty title={all.length ? 'Nothing matches' : 'Nothing recorded yet'} action={all.length ? <Button onClick={clear}>Clear filters</Button> : undefined}>{all.length ? `Searched the latest ${all.length} entries.` : 'Changes to rates, reviews, team and settings are recorded here.'}</Empty>
          : groups.map(([d, es]) => <section key={d}><h2 className="log__day">{d}</h2>{es.map((e) => <div key={e.id} className="log__row"><time className="muted num" dateTime={e.createdAt}>{time(e.createdAt, tz)}</time><div><p><strong>{e.actor}</strong> <span className="muted">{((l) => l.charAt(0).toLowerCase() + l.slice(1))(actionLabel(e.action))}</span> {readable(e.target)}</p>{e.detail && <p className="muted">{e.detail}</p>}</div></div>)}</section>)}
          {all.length >= limit && limit < 500 && <div style={{ textAlign: 'center', paddingTop: 16 }}><Button busy={q.isFetching} onClick={() => setLimit(Math.min(500, limit + 200))}>Show older entries</Button></div>}
        </Panel></>}
    </div>
  );
}
