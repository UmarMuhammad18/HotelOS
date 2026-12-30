import { useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { day, money } from '../lib/format';
import { useApi, useSend, useSession } from '../lib/hooks';
import type { Folio, Stay } from '../lib/types';
import { Button, ErrorState, Field, Panel, Segmented, Skeleton, toast } from '../ui';
import { minorAmount, shortened } from './logic';

type Method = 'card' | 'cash' | 'transfer';
const methods: { value: Method; label: string }[] = [{ value: 'card', label: 'Card' }, { value: 'cash', label: 'Cash' }, { value: 'transfer', label: 'Bank transfer' }];

/** The front desk, managers and administrators handle bills. Other teams never see one. */
export const useDesk = () => { const u = useSession()?.user; return !!u && (u.role === 'manager' || u.role === 'admin' || (u.role === 'staff' && u.department === 'front_desk')); };
export const useFolio = (stayId: string, enabled = true) => useApi<Folio>(`/stays/${stayId}/folio`, undefined, enabled);

export function PaymentForm({ stayId, folio, onPaid, onCancel }: { stayId: string; folio: Folio; onPaid?: (f: Folio) => void; onCancel?: () => void }) {
  const [amount, setAmount] = useState((folio.balanceMinor / 100).toFixed(2));
  const [method, setMethod] = useState<Method>('card');
  const [reference, setReference] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const cash = (n: number) => money(n, folio.currency);
  const minor = minorAmount(amount);
  const send = useSend((amountMinor: number) => api<Folio>(`/stays/${stayId}/payments`, { body: { amountMinor, method, ...(reference.trim() ? { reference: reference.trim() } : {}) } }), ['stays', 'guests', 'overview', 'audit']);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!minor) return setProblem('Enter an amount, such as 120.50.');
    if (minor > folio.balanceMinor) return setProblem(`Only ${cash(folio.balanceMinor)} is left to pay. Enter that or less.`);
    send.mutate(minor, { onSuccess: (f) => { toast(`${cash(minor)} recorded${f.balanceMinor > 0 ? `, ${cash(f.balanceMinor)} left to pay` : ''}`); onPaid?.(f); } });
  };
  return (
    <form className="payform stack" onSubmit={submit} noValidate>
      <div className="pair">
        <Field label={`Amount taken (${folio.currency})`} error={problem ?? send.error?.message}><input inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => { setAmount(e.target.value); setProblem(null); send.reset(); }} /></Field>
        <Field label="Reference (optional)" hint="Printed on the bill."><input autoComplete="off" maxLength={60} value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
      </div>
      <div className="stack stack--tight"><span className="field__label">Paid by</span><Segmented label="Paid by" value={method} options={methods} onChange={setMethod} /></div>
      <p className="muted small">Take the money first. This records it on the bill and does not charge a card.</p>
      <div className="cluster"><Button type="submit" variant="primary" busy={send.isPending}>{minor ? `Record ${cash(minor)}` : 'Record payment'}</Button>{onCancel && <Button onClick={onCancel}>Cancel</Button>}</div>
    </form>
  );
}

export function FolioLines({ folio }: { folio: Folio }) {
  const cash = (n: number) => money(n, folio.currency);
  return (
    <div className="folio">
      {folio.lines.length > 0 && <ul>{folio.lines.map((l) => <li key={l.id}><span>{l.description}<small>{day(l.date.slice(0, 10))}</small></span><span className="num">{cash(l.amountMinor)}</span></li>)}</ul>}
      <dl>
        <div><dt>Total</dt><dd className="num">{cash(folio.totalMinor)}</dd></div>
        <div><dt>Paid</dt><dd className="num">{cash(folio.paidMinor)}</dd></div>
        <div className="folio__due"><dt>{folio.balanceMinor < 0 ? 'In credit' : 'Left to pay'}</dt><dd className="num">{cash(Math.abs(folio.balanceMinor))}</dd></div>
      </dl>
    </div>
  );
}

/** The bill on a guest's page. */
export function FolioPanel({ stay }: { stay: Stay }) {
  const folio = useFolio(stay.id);
  const [paying, setPaying] = useState(false);
  const f = folio.data;
  return (
    <Panel title="Bill" action={f && f.balanceMinor > 0 && !paying && <Button size="sm" onClick={() => setPaying(true)}>Record a payment</Button>}>
      {folio.isPending ? <Skeleton height={32} count={4} /> : !f ? <ErrorState error={folio.error} retry={() => folio.refetch()} /> : (
        <div className="stack">
          {paying && f.balanceMinor > 0 && <PaymentForm key={f.balanceMinor} stayId={stay.id} folio={f} onPaid={(x) => { if (x.balanceMinor <= 0) setPaying(false); }} onCancel={() => setPaying(false)} />}
          {shortened(f, stay) && <p className="callout">An early check-out was started today, so nights they will not use are left off. They go back on at midnight if the guest is still here.</p>}
          {f.lines.length === 0 ? <p className="muted">Nothing has been charged yet.</p> : <FolioLines folio={f} />}
        </div>)}
    </Panel>
  );
}
