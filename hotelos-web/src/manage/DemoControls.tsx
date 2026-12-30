import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button, Dialog, Panel, toast } from '../ui';
import { api, setSession, type Session } from '../lib/api';
import { queryClient, useSend } from '../lib/hooks';

export function DemoControls() {
  const [running, setRunning] = useState<boolean | null>(null); const [asking, setAsking] = useState(false); const nav = useNavigate();
  const sim = useSend((v: boolean) => api('/demo/simulation', { body: { running: v } }), []);
  const reset = useSend(async () => { await api('/demo/reset', { method: 'POST' }); return api<Omit<Session, 'propertyId'>>('/auth/demo', { body: { as: 'admin' } }); }, []);
  const set = (v: boolean) => sim.mutate(v, { onSuccess: () => { setRunning(v); toast(v ? 'Live activity started' : 'Live activity paused'); }, onError: toast.error });
  return <>
    <Panel title="Live activity"><div className="stack"><p className="muted prose">While it runs, made-up guests and staff send requests, finish tasks and clean rooms, so the screens move during a demonstration. Pause it if you want things to hold still.</p>
      <div className="row"><Button busy={sim.isPending && sim.variables === true} disabled={running === true} onClick={() => set(true)}>Start live activity</Button><Button busy={sim.isPending && sim.variables === false} disabled={running === false} onClick={() => set(false)}>Pause live activity</Button>{running !== null && <span className="muted" role="status">{running ? 'Running' : 'Paused'}</span>}</div></div></Panel>
    <Panel title="Start again"><div className="stack"><p className="muted prose">Puts every demo property back to its opening state, with fresh history up to today. Anything you added is removed.</p><div><Button onClick={() => setAsking(true)}>Reset demo data</Button></div></div></Panel>
    <Dialog open={asking} onClose={() => setAsking(false)} title="Reset demo data?"><p>Everything added or changed since the last reset will be deleted. Anyone else using this demo will be affected too.</p>
      <div className="form-foot"><Button onClick={() => setAsking(false)}>Keep data</Button><Button variant="danger" busy={reset.isPending} onClick={() => reset.mutate(undefined, { onSuccess: (s) => { setAsking(false); queryClient.clear(); setSession({ ...s, propertyId: s.properties[0]?.id ?? null }); toast('Demo data reset'); nav('/app'); }, onError: toast.error })}>Reset demo data</Button></div></Dialog>
  </>;
}
