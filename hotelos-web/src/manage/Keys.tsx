import { useState } from 'react';
import { Copy } from 'lucide-react';
import { Button, Dialog, Empty, ErrorState, Field, Panel, Skeleton, toast } from '../ui';
import { api } from '../lib/api';
import { useApi, useSend, useSession } from '../lib/hooks';
import { ago, day } from '../lib/format';
import type { ApiKey, Property } from '../lib/types';
import { copyText } from './clipboard';

export function Keys({ property }: { property: Property }) {
  const q = useApi<ApiKey[]>('/integrations/keys'); const props = useSession()?.properties ?? [];
  const [adding, setAdding] = useState(false); const [name, setName] = useState(''); const [made, setMade] = useState<(ApiKey & { secret: string }) | null>(null); const [gone, setGone] = useState<ApiKey | null>(null);
  const create = useSend(() => api<ApiKey & { secret: string }>('/integrations/keys', { body: { name: name.trim(), propertyId: property.id } }), ['integrations', 'audit']);
  const remove = useSend((id: string) => api<void>(`/integrations/keys/${id}`, { method: 'DELETE' }), ['integrations', 'audit']);
  const copy = async () => (await copyText(made!.secret)) ? toast('Key copied') : toast.error('Copying was blocked. Select the key and copy it instead.');
  return (
    <Panel title="API keys" action={<Button size="sm" onClick={() => { setName(''); setAdding(true); }}>Create a key</Button>}>
      <p className="muted small prose" style={{ marginBottom: 16 }}>A key lets another system, such as your booking system or a room sensor, send reservations, room changes and events to HotelOS. Each key works for one property.</p>
      {q.isPending ? <Skeleton height={48} count={2} /> : !q.data ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !q.data.length ? <Empty title="No keys yet">Create one when you are ready to connect a system.</Empty>
        : <div className="table-wrap" style={{ margin: '0 -16px -16px' }}><table className="table table--cards"><thead><tr><th scope="col">Name</th><th scope="col">Property</th><th scope="col">Starts with</th><th scope="col">Created</th><th scope="col">Last used</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{q.data.map((k) => <tr key={k.id}><td className="prop-name">{k.name}</td><td data-label="Property">{props.find((p) => p.id === k.propertyId)?.name ?? 'Unknown'}</td><td data-label="Starts with"><code>{k.prefix}</code></td><td data-label="Created">{day(k.createdAt)}</td><td data-label="Last used">{k.lastUsedAt ? ago(k.lastUsedAt) : <span className="muted">Never</span>}</td><td className="right"><Button size="sm" variant="quiet" onClick={() => setGone(k)}>Revoke<span className="sr-only"> {k.name}</span></Button></td></tr>)}</tbody></table></div>}
      <Dialog open={adding} onClose={() => setAdding(false)} title="Create an API key">
        <form className="stack" onSubmit={(e) => { e.preventDefault(); create.mutate(undefined, { onSuccess: (k) => { setAdding(false); setMade(k); }, onError: toast.error }); }}>
          <Field label="Name" hint={`What will use it, for example "Booking system". It will work for ${property.name}.`}><input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <div className="form-foot"><Button onClick={() => setAdding(false)}>Cancel</Button><Button type="submit" variant="primary" busy={create.isPending} disabled={!name.trim()}>Create key</Button></div></form></Dialog>
      <Dialog open={made !== null} onClose={() => setMade(null)} title="Copy your key now">{made && <><p>This is the only time the full key for <strong>{made.name}</strong> is shown. Store it somewhere safe, and send it as the <code>X-Api-Key</code> header.</p>
        <div className="secret"><code>{made.secret}</code><Button onClick={copy}><Copy size={16} />Copy</Button></div><div className="form-foot"><Button variant="primary" onClick={() => setMade(null)}>I've saved it</Button></div></>}</Dialog>
      <Dialog open={gone !== null} onClose={() => setGone(null)} title={`Revoke ${gone?.name ?? ''}?`}><p>Anything using this key stops working straight away. This can't be undone.</p>
        <div className="form-foot"><Button onClick={() => setGone(null)}>Keep key</Button><Button variant="danger" busy={remove.isPending} onClick={() => gone && remove.mutate(gone.id, { onSuccess: () => { toast('Key revoked'); setGone(null); }, onError: toast.error })}>Revoke key</Button></div></Dialog>
    </Panel>
  );
}
