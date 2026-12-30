import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button, Field, PageHead, Panel, toast } from '../ui';
import { api, getSession, setSession } from '../lib/api';
import { useConfig, useProperty, useSend } from '../lib/hooks';
import type { Property } from '../lib/types';
import { DemoControls } from './DemoControls';
import { Import } from './Import';
import { Keys } from './Keys';
import './manage.css';

type Tab = 'property' | 'integrations' | 'demo';
const FIELDS = ['name', 'phone', 'checkInTime', 'checkOutTime', 'quietHoursStart', 'quietHoursEnd', 'wifiName', 'wifiPassword'] as const;

export default function Settings() {
  const [sp] = useSearchParams(); const config = useConfig(); const property = useProperty();
  const tabs: { id: Tab; label: string }[] = [{ id: 'property', label: 'Property' }, { id: 'integrations', label: 'Integrations' }, ...(config.data?.demoMode ? [{ id: 'demo' as const, label: 'Demo' }] : [])];
  const tab = tabs.find((t) => t.id === sp.get('section'))?.id ?? 'property';
  return (
    <div className="mg">
      <PageHead title="Settings" sub={property ? `For ${property.name}. To change another hotel, switch to it first.` : undefined} />
      <nav className="mg-tabs" aria-label="Settings sections">{tabs.map((t) => <Link key={t.id} to={`?section=${t.id}`} aria-current={t.id === tab ? 'page' : undefined}>{t.label}</Link>)}</nav>
      {!property ? null : tab === 'property' ? <PropertyForm key={property.id} property={property} /> : tab === 'integrations' ? <><Keys property={property} /><Import key={property.id} property={property} /></> : <DemoControls />}
    </div>
  );
}

function PropertyForm({ property }: { property: Property }) {
  const pick = (p: Property) => Object.fromEntries(FIELDS.map((k) => [k, p[k] ?? ''])) as Pick<Property, (typeof FIELDS)[number]>;
  const [f, set] = useState(pick(property)); const [error, setError] = useState<string | null>(null);
  const saved = pick(property); const changed = FIELDS.filter((k) => f[k] !== saved[k]);
  const save = useSend((body: Partial<Property>) => api<Property>(`/properties/${property.id}`, { method: 'PATCH', body }), ['overview', 'portfolio', 'audit']);
  const input = (k: (typeof FIELDS)[number]) => ({ value: f[k], onChange: (e: { target: { value: string } }) => set({ ...f, [k]: e.target.value }) });
  const submit = () => {
    setError(null);
    save.mutate(Object.fromEntries(changed.map((k) => [k, f[k].trim()])), {
      onSuccess: (p) => {
        const s = getSession(); if (s) setSession({ ...s, properties: s.properties.map((x) => (x.id === p.id ? { ...x, ...p } : x)) });
        set(pick(p)); toast('Property details saved');
      }, onError: (e) => setError(e.message),
    });
  };
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <Panel title="Details"><div className="form-grid"><Field label="Property name"><input required maxLength={120} {...input('name')} /></Field><Field label="Front desk phone" hint="Guests see this, and can tap it to call."><input type="tel" {...input('phone')} /></Field></div></Panel>
      <Panel title="Times"><div className="form-grid">
        <Field label="Check-in from"><input type="time" required {...input('checkInTime')} /></Field><Field label="Check-out by"><input type="time" required {...input('checkOutTime')} /></Field>
        <Field label="Quiet hours start"><input type="time" required {...input('quietHoursStart')} /></Field><Field label="Quiet hours end"><input type="time" required {...input('quietHoursEnd')} /></Field></div>
        <p className="muted small" style={{ marginTop: 12 }}>Times are local to the property ({property.timezone.replace(/_/g, ' ')}).</p></Panel>
      <Panel title="Guest wifi"><div className="form-grid"><Field label="Network name"><input autoCapitalize="none" spellCheck={false} {...input('wifiName')} /></Field><Field label="Password" hint="Shown to guests during their stay."><input autoCapitalize="none" autoComplete="off" spellCheck={false} {...input('wifiPassword')} /></Field></div></Panel>
      {error && <p className="callout callout--bad" role="alert">{error}</p>}
      <div className="form-foot">{changed.length > 0 && <Button onClick={() => { set(saved); setError(null); }}>Discard changes</Button>}<Button type="submit" variant="primary" busy={save.isPending} disabled={!changed.length}>Save changes</Button></div>
    </form>
  );
}
