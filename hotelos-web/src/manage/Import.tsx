import { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { Button, Field, Panel, Segmented, Tag, toast } from '../ui';
import { api } from '../lib/api';
import { useSend } from '../lib/hooks';
import type { ImportResult, Property } from '../lib/types';
import { downloadCsv, parseCsv, toCsv } from './logic';

type Kind = 'rooms' | 'reservations';
export const TEMPLATES: Record<Kind, { columns: [name: string, help: string][]; rows: string[][] }> = {
  rooms: { columns: [['number', 'Room number (required)'], ['floor', 'Whole number'], ['type', 'standard, deluxe or suite'], ['rate', 'Nightly rate, such as 189.00'], ['note', 'Anything staff should know about the room']], rows: [['101', '1', 'standard', '149.00', ''], ['102', '1', 'deluxe', '189.00', 'Connects to 103']] },
  reservations: {
    columns: [['booking_ref', 'Your reference for the booking (required)'], ['first_name', 'First name'], ['last_name', 'Last name (required)'], ['check_in', 'Such as 2027-05-28 or 28/05/2027 (required)'], ['check_out', 'Such as 2027-05-31 (required)'],
      ['room_type', 'standard, deluxe or suite'], ['room_number', 'Leave empty to choose at check-in'], ['adults', 'Whole number'], ['rate', 'Nightly rate'], ['email', 'Email address'], ['phone', 'Phone number'], ['source', 'Where the booking came from']],
    rows: [['EXAMPLE-1', 'Sam', 'Example', '2027-05-28', '2027-05-31', 'standard', '', '2', '149.00', 'sam@example.com', '', 'Direct']],
  },
};
const PREVIEW = 50;

export function Import({ property }: { property: Property }) {
  const [kind, setKind] = useState<Kind>('rooms'); const [file, setFile] = useState<{ name: string; csv: string } | null>(null); const [paste, setPaste] = useState<string | null>(null);
  const [check, setCheck] = useState<ImportResult | null>(null); const [error, setError] = useState<string | null>(null); const [done, setDone] = useState<ImportResult | null>(null);
  const picker = useRef<HTMLInputElement>(null); const t = TEMPLATES[kind];
  const run = useSend((v: { csv: string; dryRun: boolean }) => api<ImportResult>('/integrations/import', { body: { propertyId: property.id, kind, csv: v.csv, dryRun: v.dryRun } }), ['rooms', 'guests', 'overview', 'revenue', 'audit']);
  const reset = () => { setFile(null); setCheck(null); setError(null); setPaste(null); if (picker.current) picker.current.value = ''; };
  const dry = (name: string, csv: string) => {
    setFile({ name, csv }); setCheck(null); setDone(null); setError(null);
    if (parseCsv(csv).length < 2) { setError('There are no rows under the headings. Add at least one and try again.'); return; }
    run.mutate({ csv, dryRun: true }, { onSuccess: setCheck, onError: (e) => setError(e.message) });
  };
  const commit = () => file && run.mutate({ csv: file.csv, dryRun: false }, { onSuccess: (r) => { setDone(r); reset(); toast('Import finished'); }, onError: (e) => setError(e.message) });
  const rows = file ? parseCsv(file.csv) : []; const head = rows[0]?.cells ?? [];
  const byLine = new Map<number, string[]>(); check?.errors.forEach((e) => byLine.set(e.line, [...(byLine.get(e.line) ?? []), e.message]));
  // Rows with problems come first, so they are seen without scrolling.
  const body = rows.slice(1).sort((a, b) => Number(byLine.has(b.line)) - Number(byLine.has(a.line)) || a.line - b.line);
  const good = check ? check.created + check.updated : 0; const bad = check ? Math.max(0, check.rows - good) : 0;
  return (
    <Panel title="Import from a spreadsheet">
      <div className="stack">
        <p className="muted small prose">Bring rooms or reservations into {property.name} from a CSV file. HotelOS checks every row first and changes nothing until you confirm. The template has example rows; replace them with your own. Rows that already exist are updated, not duplicated.</p>
        <div className="row"><Segmented label="What to import" value={kind} onChange={(k) => { setKind(k); reset(); setDone(null); }} options={[{ value: 'rooms', label: 'Rooms' }, { value: 'reservations', label: 'Reservations' }]} />
          <Button size="sm" variant="quiet" onClick={() => downloadCsv(`hotelos-${kind}-template.csv`, toCsv([t.columns.map(([c]) => c), ...t.rows]))}><Download size={16} />Download {kind} template</Button></div>
        <details className="small"><summary>Columns in this file</summary><dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 16px', marginTop: 8 }}>{t.columns.map(([c, h]) => <div key={c} style={{ display: 'contents' }}><dt><code>{c}</code></dt><dd className="muted">{h}</dd></div>)}</dl></details>
        {done && <p className="callout callout--ok" role="status">Import finished. {done.created} added, {done.updated} updated{done.errors.length ? `, ${done.rows - done.created - done.updated} skipped` : ''}.</p>}
        <div className="row"><input ref={picker} className="sr-only" type="file" id="csv" tabIndex={-1} aria-label="CSV file" accept=".csv,text/csv" onChange={async (e) => { const f = e.target.files?.[0]; if (f) dry(f.name, await f.text()); }} />
          <Button variant={file ? 'secondary' : 'primary'} busy={run.isPending && !check} onClick={() => { if (picker.current) picker.current.value = ''; picker.current?.click(); }}><Upload size={16} />{file ? 'Choose another file' : 'Choose a CSV file'}</Button>
          {!file && paste === null && <Button variant="quiet" onClick={() => setPaste('')}>Paste rows instead</Button>}</div>
        {!file && paste !== null && <form className="stack" onSubmit={(e) => { e.preventDefault(); dry('Pasted rows', paste); }}><Field label="CSV rows" hint="Include the heading row."><textarea rows={6} spellCheck={false} value={paste} onChange={(e) => setPaste(e.target.value)} /></Field><div className="row"><Button type="submit" variant="primary" disabled={!paste.trim()}>Check rows</Button><Button variant="quiet" onClick={() => setPaste(null)}>Cancel</Button></div></form>}
        {error && <p className="callout callout--bad" role="alert">{error}</p>}
        {file && run.isPending && !check && <p className="muted" role="status">Checking {file.name}…</p>}
        {file && check && <>
          <div role="status" className="row"><strong>{file.name}</strong><Tag tone="ok">{check.created} to add</Tag><Tag tone="info">{check.updated} to update</Tag>{bad > 0 && <Tag tone="bad">{bad} with problems</Tag>}</div>
          {bad > 0 && <p className="callout callout--warn">{good ? 'Rows with problems are skipped. Fix them and import the file again, or carry on without them.' : 'No row can be imported yet. Fix the problems below and choose the file again.'}</p>}
          <div className="table-wrap chart__table" style={{ maxHeight: 360 }} tabIndex={0} role="region" aria-label="Preview of rows"><table className="table"><thead><tr><th scope="col">Line</th>{head.map((h, i) => <th scope="col" key={i}>{h}</th>)}<th scope="col">Check</th></tr></thead>
            <tbody>{body.slice(0, PREVIEW).map((r) => { const e = byLine.get(r.line); return <tr key={r.line} className={e ? 'row-bad' : undefined}><td className="num">{r.line}</td>{head.map((_, i) => <td key={i}>{r.cells[i]}</td>)}<td>{e ? <strong>{e.join(' ')}</strong> : 'Ready'}</td></tr>; })}</tbody></table></div>
          {body.length > PREVIEW && <p className="muted small">Showing {PREVIEW} of {body.length} rows, problems first.</p>}
          {[...byLine].filter(([l]) => !body.some((r) => r.line === l)).map(([l, m]) => <p key={l} className="callout callout--bad">Line {l}: {m.join(' ')}</p>)}
          <div className="form-foot"><Button onClick={reset}>Cancel</Button><Button variant="primary" busy={run.isPending} disabled={!good} onClick={commit}>Import {good} {good === 1 ? 'row' : 'rows'}</Button></div>
        </>}
      </div>
    </Panel>
  );
}
