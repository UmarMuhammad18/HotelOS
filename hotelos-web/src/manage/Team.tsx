import { useState } from 'react';
import { Copy, UserPlus } from 'lucide-react';
import { Button, Dialog, Empty, ErrorState, Field, PageHead, Panel, Skeleton, Tag, toast } from '../ui';
import { api, ApiError } from '../lib/api';
import { useApi, useSend, useSession } from '../lib/hooks';
import { ago, departmentLabel } from '../lib/format';
import type { Department, Property, Role, TeamMember } from '../lib/types';
import { copyText } from './clipboard';
import { useIsAdmin } from './shared';

type TeamRole = Exclude<Role, 'guest'>;
const roleLabel: Record<Role, string> = { admin: 'Administrator', manager: 'Manager', staff: 'Staff', guest: 'Guest' };
const roleHint: Record<TeamRole, string> = {
  staff: 'Rooms, tasks, guests, inbox and handover at their properties.', manager: 'Everything staff can do, plus insights, revenue and reviews.', admin: 'Every property, plus team, settings and integrations.',
};
interface Form { name: string; email: string; role: TeamRole; department: Department | ''; propertyIds: string[] }

export default function Team() {
  const admin = useIsAdmin(); const s = useSession(); const props = s?.properties ?? [];
  const q = useApi<TeamMember[]>('/team');
  const [find, setFind] = useState(''); const [editing, setEditing] = useState<TeamMember | 'new' | null>(null); const [off, setOff] = useState<TeamMember | null>(null);
  const [pass, setPass] = useState<{ member: TeamMember; temporaryPassword: string; reset?: boolean } | null>(null);
  const [resetting, setResetting] = useState<TeamMember | null>(null);
  const reset = useSend((m: TeamMember) => api<{ temporaryPassword: string }>(`/team/${m.id}/reset-password`, { method: 'POST' }), ['team', 'audit']);
  const update = useSend((v: { id: string; body: object }) => api<TeamMember>(`/team/${v.id}`, { method: 'PATCH', body: v.body }), ['team', 'staff', 'audit']);
  const list = (q.data ?? []).filter((m) => `${m.name} ${m.email} ${m.department ? departmentLabel[m.department] : ''} ${roleLabel[m.role]}`.toLowerCase().includes(find.trim().toLowerCase()))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  const setActive = (m: TeamMember, active: boolean) => update.mutate({ id: m.id, body: { active } }, { onSuccess: () => { setOff(null); toast(active ? `${m.name} can sign in again` : `${m.name} can no longer sign in`); }, onError: toast.error });
  const at = (m: TeamMember) => m.role === 'admin' ? 'All properties' : m.propertyIds.map((id) => props.find((p) => p.id === id)?.name).filter(Boolean).join(', ') || 'None you can see';
  return (
    <div className="mg">
      <PageHead title="Team" sub={admin ? 'Who can sign in, and what they can see.' : 'Who works here. Ask an administrator to add or change people.'}>{admin && <Button variant="primary" onClick={() => setEditing('new')}><UserPlus size={16} />Add a person</Button>}</PageHead>
      {q.isPending ? <Skeleton height={56} count={6} /> : !q.data ? <Panel><ErrorState error={q.error} retry={() => q.refetch()} /></Panel> : <>
        <div className="filters"><Field label="Find someone"><input type="search" value={find} placeholder="Name, email or department" onChange={(e) => setFind(e.target.value)} /></Field></div>
        <Panel>{!list.length ? <Empty title={find ? 'No one matches' : 'No one here yet'} action={find ? <Button onClick={() => setFind('')}>Clear search</Button> : undefined}>{find ? 'Check the spelling or try a department.' : 'People you add appear here.'}</Empty> :
          <div className="table-wrap" style={{ margin: -16 }}><table className="table table--cards">
            <thead><tr><th scope="col">Name</th><th scope="col">Role</th><th scope="col">Department</th><th scope="col">Properties</th><th scope="col">Last seen</th>{admin && <th scope="col"><span className="sr-only">Actions</span></th>}</tr></thead>
            <tbody>{list.map((m) => <tr key={m.id} data-off={m.active ? undefined : ''}>
              <td><span><span className="prop-name">{m.name}</span> {m.id === s?.user.id && <Tag>You</Tag>} {!m.active && <Tag>Deactivated</Tag>}<br /><span className="muted small" style={{ overflowWrap: 'anywhere' }}>{m.email}</span></span></td>
              <td data-label="Role">{roleLabel[m.role]}</td><td data-label="Department">{m.department ? departmentLabel[m.department] : <span className="muted">Any</span>}</td><td data-label="Properties">{at(m)}</td><td data-label="Last seen">{m.lastSeenAt ? ago(m.lastSeenAt) : <span className="muted">Never</span>}</td>
              {admin && <td className="right"><span className="row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>{m.active ? <><Button size="sm" onClick={() => setEditing(m)}>Edit<span className="sr-only"> {m.name}</span></Button>{m.id !== s?.user.id && <Button size="sm" variant="quiet" onClick={() => setResetting(m)}>Reset password<span className="sr-only"> for {m.name}</span></Button>}{m.id !== s?.user.id && <Button size="sm" variant="quiet" onClick={() => setOff(m)}>Deactivate<span className="sr-only"> {m.name}</span></Button>}</>
                : <Button size="sm" busy={update.isPending && update.variables?.id === m.id} onClick={() => setActive(m, true)}>Reactivate<span className="sr-only"> {m.name}</span></Button>}</span></td>}
            </tr>)}</tbody></table></div>}</Panel></>}
      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add a person' : `Edit ${editing?.name ?? ''}`}>
        {editing && <PersonForm member={editing === 'new' ? null : editing} properties={props} self={editing !== 'new' && editing.id === s?.user.id} onCancel={() => setEditing(null)} onSaved={(r) => { setEditing(null); if (r) setPass(r); }} />}
      </Dialog>
      <Dialog open={pass !== null} onClose={() => setPass(null)} title="Temporary password">{pass && <Password {...pass} onDone={() => setPass(null)} />}</Dialog>
      <Dialog open={resetting !== null} onClose={() => setResetting(null)} title={`Reset password for ${resetting?.name ?? ''}?`}>
        <p>They'll be signed out everywhere and will need the new temporary password to get back in.</p>
        <div className="form-foot"><Button onClick={() => setResetting(null)}>Cancel</Button><Button variant="primary" busy={reset.isPending} onClick={() => resetting && reset.mutate(resetting, { onSuccess: (r) => { setPass({ member: resetting, temporaryPassword: r.temporaryPassword, reset: true }); setResetting(null); }, onError: toast.error })}>Reset password</Button></div>
      </Dialog>
      <Dialog open={off !== null} onClose={() => setOff(null)} title={`Deactivate ${off?.name ?? ''}?`}>
        <p>They won't be able to sign in. Their past work stays in the records, and you can reactivate them later.</p>
        <div className="form-foot"><Button onClick={() => setOff(null)}>Keep active</Button><Button variant="danger" busy={update.isPending} onClick={() => off && setActive(off, false)}>Deactivate</Button></div>
      </Dialog>
    </div>
  );
}

function PersonForm({ member, properties, self, onCancel, onSaved }: { member: TeamMember | null; properties: Property[]; self: boolean; onCancel: () => void; onSaved: (r: { member: TeamMember; temporaryPassword: string } | null) => void }) {
  const [f, set] = useState<Form>({ name: member?.name ?? '', email: member?.email ?? '', role: (member?.role as TeamRole) ?? 'staff', department: member?.department ?? '', propertyIds: member?.propertyIds ?? (properties.length === 1 ? [properties[0].id] : []) });
  const [error, setError] = useState<string | null>(null); const [propError, setPropError] = useState(false);
  const save = useSend(async () => {
    const ids = f.role === 'admin' ? properties.map((p) => p.id) : f.propertyIds;
    if (member) { await api<TeamMember>(`/team/${member.id}`, { method: 'PATCH', body: { ...(self ? {} : { role: f.role }), department: f.department || null, propertyIds: ids } }); return null; }
    return api<{ member: TeamMember; temporaryPassword: string }>('/team', { body: { name: f.name.trim(), email: f.email.trim(), role: f.role, ...(f.department ? { department: f.department } : {}), propertyIds: ids } });
  }, ['team', 'staff', 'audit']);
  const submit = () => {
    setError(null); const missing = f.role !== 'admin' && !f.propertyIds.length; setPropError(missing); if (missing) return;
    save.mutate(undefined, { onSuccess: (r) => { if (member) toast('Changes saved'); onSaved(r); }, onError: (e) => setError(e instanceof ApiError ? e.message : 'That did not save. Try again.') });
  };
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      {!member && <><Field label="Full name"><input required autoComplete="off" value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} /></Field>
        <Field label="Work email"><input required type="email" autoComplete="off" value={f.email} onChange={(e) => set({ ...f, email: e.target.value })} /></Field></>}
      <Field label="Role" hint={self ? 'You cannot change your own role.' : roleHint[f.role]}><select disabled={self} value={f.role} onChange={(e) => set({ ...f, role: e.target.value as TeamRole })}>{(['staff', 'manager', 'admin'] as const).map((r) => <option key={r} value={r}>{roleLabel[r]}</option>)}</select></Field>
      <Field label="Department" hint="Staff see their own department's tasks first."><select required={f.role === 'staff'} value={f.department} onChange={(e) => set({ ...f, department: e.target.value as Department | '' })}><option value="">{f.role === 'staff' ? 'Choose a department' : 'No single department'}</option>{Object.entries(departmentLabel).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
      {f.role !== 'admin' && <fieldset className="checks"><legend>Properties</legend>{properties.map((p) => <label key={p.id}><input type="checkbox" checked={f.propertyIds.includes(p.id)} onChange={(e) => { setPropError(false); set({ ...f, propertyIds: e.target.checked ? [...f.propertyIds, p.id] : f.propertyIds.filter((x) => x !== p.id) }); }} />{p.name}</label>)}{propError && <span className="field__error" role="alert">Choose at least one property.</span>}</fieldset>}
      {error && <p className="callout callout--bad" role="alert">{error}</p>}
      <div className="form-foot"><Button onClick={onCancel}>Cancel</Button><Button type="submit" variant="primary" busy={save.isPending}>{member ? 'Save changes' : 'Add person'}</Button></div>
    </form>
  );
}

function Password({ member, temporaryPassword, reset, onDone }: { member: TeamMember; temporaryPassword: string; reset?: boolean; onDone: () => void }) {
  const copy = async () => (await copyText(temporaryPassword)) ? toast('Password copied') : toast.error('Copying was blocked. Select the password and copy it instead.');
  return <><p><strong>{member.name}</strong> {reset ? 'has a new password' : 'has been added'}. Give them this password in person or by phone. They sign in with {member.email} and choose their own.</p>
    <div className="secret"><code>{temporaryPassword}</code><Button onClick={copy}><Copy size={16} />Copy</Button></div>
    <p className="callout callout--warn">This is the only time it is shown. If it is lost, an administrator can reset it.</p>
    <div className="form-foot"><Button variant="primary" onClick={onDone}>I've saved it</Button></div></>;
}
