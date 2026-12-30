import { useRouter } from 'expo-router';
import { Bell, GitCompareArrows, Siren } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import { selectProperty } from '../lib/auth';
import { changesStore } from '../lib/changes';
import { plural } from '../lib/format';
import { useApi } from '../lib/query';
import { useProperty, useSession } from '../lib/session';
import type { Notification } from '../lib/types';
import { Button, Choices, IconButton, Notice } from './base';
import { Sheet } from './feedback';

/** Emergency and notifications, one tap from every main screen. */
export function StaffActions() {
  const router = useRouter(); const unread = useApi<Notification[]>('/notifications').data?.some((n) => !n.read);
  return <><IconButton icon={Siren} tone="bad" label="Report an emergency" onPress={() => router.push('/staff/emergency')} /><IconButton icon={Bell} label={unread ? 'Notifications, some unread' : 'Notifications'} badge={unread} onPress={() => router.push('/staff/notifications')} /></>;
}
/** The property name under a title. People with more than one can switch here. */
export function usePropertySwitch() {
  const s = useSession(); const property = useProperty(); const [open, setOpen] = useState(false);
  const many = (s?.properties.length ?? 0) > 1;
  return {
    sub: property?.name ?? '', onSub: many ? () => setOpen(true) : undefined, subLabel: many ? `${property?.name}. Switch property` : undefined,
    sheet: many ? (
      <Sheet open={open} onClose={() => setOpen(false)} title="Switch property">
        <Choices value={property?.id ?? null} options={s!.properties.map((p) => ({ value: p.id, label: p.name }))} onChange={(id) => { selectProperty(id); setOpen(false); }} />
      </Sheet>
    ) : null,
  };
}
/** Shown wherever someone works until every conflict has been decided. */
export function ConflictNotice() {
  const router = useRouter(); const n = changesStore.use().filter((c) => c.conflict).length;
  if (!n) return null;
  return <Notice tone="warn" icon={GitCompareArrows} title={`${plural(n, 'change')} ${n === 1 ? 'needs' : 'need'} a decision`}><View style={{ gap: 10 }}><Button label="Review" onPress={() => router.push('/staff/changes')} /></View></Notice>;
}
