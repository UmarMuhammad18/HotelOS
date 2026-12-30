import { useMemo, useState } from 'react';
import { Copy, Star } from 'lucide-react';
import { Button, Empty, ErrorState, Field, PageHead, Panel, Segmented, Skeleton, Tag, toast } from '../ui';
import { api } from '../lib/api';
import { useApi, useSend } from '../lib/hooks';
import { ago, day } from '../lib/format';
import type { Review } from '../lib/types';
import { copyText } from './clipboard';
import './manage.css';

export function Stars({ rating }: { rating: number }) {
  return <span className="stars"><span className="sr-only">Rated {rating} out of 5</span>{[1, 2, 3, 4, 5].map((n) => <Star key={n} size={16} data-on={n <= rating || undefined} aria-hidden="true" />)}<span aria-hidden="true">{rating} of 5</span></span>;
}

export default function Reviews() {
  const [status, setStatus] = useState<'unanswered' | 'all'>('unanswered');
  const q = useApi<Review[]>('/reviews', { status });
  // Unanswered first, then newest.
  const list = useMemo(() => [...(q.data ?? [])].sort((a, b) => Number(!!a.response) - Number(!!b.response) || b.createdAt.localeCompare(a.createdAt)), [q.data]);
  return (
    <div className="mg">
      <PageHead title="Reviews" sub="Answer what guests said about their stay."><Segmented label="Show" value={status} onChange={setStatus} options={[{ value: 'unanswered', label: 'Needs a reply' }, { value: 'all', label: 'All reviews' }]} /></PageHead>
      <p className="callout">Replies are saved in HotelOS only. They are not posted to outside review sites, so copy your reply across if the review was left somewhere else.</p>
      {q.isPending ? <Skeleton height={150} count={3} /> : !q.data ? <Panel><ErrorState error={q.error} retry={() => q.refetch()} /></Panel>
        : !list.length ? <Panel><Empty title={status === 'unanswered' ? 'Every review has a reply' : 'No reviews yet'} action={status === 'unanswered' && <Button onClick={() => setStatus('all')}>See all reviews</Button>}>{status === 'unanswered' ? 'New reviews land here as guests leave them.' : 'Guests are invited to leave one when they check out.'}</Empty></Panel>
        : <Panel><ul className="lines">{list.map((r) => <li key={r.id}><Item r={r} /></li>)}</ul></Panel>}
    </div>
  );
}

function Item({ r }: { r: Review }) {
  const [text, setText] = useState<string | null>(null);
  const draft = useSend(() => api<{ draft: string }>(`/reviews/${r.id}/draft`, { method: 'POST' }), []);
  const send = useSend((response: string) => api<Review>(`/reviews/${r.id}/respond`, { body: { response } }), ['reviews']);
  const suggest = () => {
    const before = text;
    draft.mutate(undefined, { onSuccess: (x) => { setText(x.draft); if (before?.trim()) toast('Your text was replaced with a draft', { label: 'Undo', run: () => setText(before) }); }, onError: toast.error });
  };
  const save = () => { const v = text?.trim(); if (v) send.mutate(v, { onSuccess: () => { toast('Reply saved in HotelOS'); setText(null); }, onError: toast.error }); };
  const copy = async () => (await copyText(r.response!)) ? toast('Reply copied') : toast.error('Copying was blocked. Select the text and copy it instead.');
  return (
    <article className="review">
      <div className="review__meta"><strong>{r.guestName}</strong><Stars rating={r.rating} /><span>{r.source}</span><time dateTime={r.createdAt}>{day(r.createdAt)}</time>{!r.response && r.rating <= 2 && <Tag tone="warn">Unhappy guest</Tag>}</div>
      <p className="prose">{r.comment || <span className="muted">Rating only, no comment.</span>}</p>
      {r.response && text === null ? <div className="reply"><div className="row row--between small muted"><span>Your reply{r.respondedAt && `, ${ago(r.respondedAt)}`}</span><span className="row"><Button size="sm" variant="quiet" onClick={copy}><Copy size={15} />Copy</Button><Button size="sm" variant="quiet" onClick={() => setText(r.response)}>Edit</Button></span></div><p>{r.response}</p></div>
        : text === null ? <div className="row"><Button variant="primary" busy={draft.isPending} onClick={suggest}>Draft a reply</Button><Button onClick={() => setText('')}>Write my own</Button></div>
        : <form className="stack prose" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <Field label={`Reply to ${r.guestName}`} hint="Read it through before saving. Nothing is saved until you do."><textarea rows={6} autoFocus value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} /></Field>
          <div className="row"><Button type="submit" variant="primary" busy={send.isPending} disabled={!text.trim()}>Save reply</Button><Button busy={draft.isPending} onClick={suggest}>{text.trim() ? 'Replace with a draft' : 'Draft for me'}</Button><Button variant="quiet" onClick={() => setText(null)}>Cancel</Button></div>
        </form>}
    </article>
  );
}
