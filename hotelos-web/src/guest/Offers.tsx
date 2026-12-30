import { useState } from 'react';
import { Button, ButtonLink, Dialog, Empty, Skeleton, Tag, toast } from '../ui';
import { api } from '../lib/api';
import { useApi, useSend } from '../lib/hooks';
import { money } from '../lib/format';
import type { Offer } from '../lib/types';
import { LoadError, Title, useStay } from './shared';

export default function Offers() {
  const stay = useStay(); const h = stay.data; const q = useApi<Offer[]>('/guest/offers'); const [pick, setPick] = useState<Offer | null>(null);
  const take = useSend((id: string) => api<Offer>(`/guest/offers/${id}/accept`, { method: 'POST' }), ['guest']);
  if (q.isPending || stay.isPending) return <Skeleton height={140} count={3} />;
  if (!q.data || !h) return <LoadError error={q.error ?? stay.error} retry={() => { q.refetch(); stay.refetch(); }} />;
  const over = h.stay.status === 'departed' || h.stay.status === 'cancelled'; const price = (o: Offer) => (o.priceMinor > 0 ? money(o.priceMinor, h.property.currency) : 'No charge');
  const list = over ? q.data.filter((o) => o.status === 'accepted') : q.data;
  return <>
    <Title sub={over ? undefined : 'Extras you can add. Nothing is charged until you confirm.'}>Offers</Title>
    {!list.length ? <div className="g-card"><Empty title={over ? 'Your stay has ended' : 'No offers right now'} action={over ? <ButtonLink to="/stay/bill">See your bill</ButtonLink> : undefined}>{over ? 'Offers are for guests staying with us.' : 'If something comes up for your room or dates, it will appear here.'}</Empty></div>
      : <ul className="g-offers">{list.map((o) => <li key={o.id} className="g-card"><div><h2>{o.title}</h2><p className="g-muted">{o.description}</p></div><div className="g-offers__foot"><strong>{price(o)}</strong>{o.status === 'accepted' ? <Tag tone="ok">Added to your stay</Tag> : <Button size="lg" variant="primary" onClick={() => setPick(o)}>Add to stay<span className="sr-only">: {o.title}</span></Button>}</div></li>)}</ul>}
    <Dialog open={pick !== null} onClose={() => setPick(null)} title={pick?.title ?? ''}>{pick && <><p>{pick.priceMinor > 0 ? <><strong>{price(pick)}</strong> will be added to your bill, to pay when you settle up. The team will arrange the rest.</> : 'There is no charge. The team will arrange the rest.'}</p>
      <div className="g-stack" style={{ gap: 8 }}><Button size="lg" block variant="primary" busy={take.isPending} onClick={() => take.mutate(pick.id, { onSuccess: () => { setPick(null); toast(`${pick.title} added to your stay`); }, onError: toast.error })}>{pick.priceMinor > 0 ? `Add for ${price(pick)}` : 'Add to stay'}</Button><Button size="lg" block variant="quiet" onClick={() => setPick(null)}>Not now</Button></div></>}</Dialog>
  </>;
}
