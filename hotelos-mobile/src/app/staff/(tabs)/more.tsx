import { useRouter, type Href } from 'expo-router';
import { Bell, ChevronRight, ClipboardList, GitCompareArrows, KeySquare, LogOut, Phone, Siren, type LucideIcon } from 'lucide-react-native';
import { Linking, Pressable, View } from 'react-native';
import { changesStore } from '../../../lib/changes';
import { departmentLabel, plural } from '../../../lib/format';
import { haptic } from '../../../lib/haptics';
import { useApi } from '../../../lib/query';
import { useProperty, useSession } from '../../../lib/session';
import type { Handover, Notification } from '../../../lib/types';
import { useC } from '../../../theme';
import { Button, Panel, Row, Rows, Section, T } from '../../../ui/base';
import { Screen } from '../../../ui/screen';
import { AppSettings, leave } from '../../../ui/settings';
import { PushToggle } from '../../../ui/offer-push';
import { usePropertySwitch } from '../../../ui/staff';

const roleLabel = { admin: 'Administrator', manager: 'Manager', staff: 'Team member', guest: 'Guest' };

export default function More() {
  const s = useSession()!; const property = useProperty(); const { sheet, onSub } = usePropertySwitch();
  const unread = useApi<Notification[]>('/notifications').data?.filter((n) => !n.read).length ?? 0;
  const latest = useApi<Handover[]>('/handover').data?.[0];
  const changes = changesStore.use(); const conflicts = changes.filter((c) => c.conflict).length;
  return (
    <Screen title={s.user.name} sub={[s.user.department ? departmentLabel[s.user.department] : roleLabel[s.user.role], property?.name].filter(Boolean).join(', ')}>
      <Rows>
        <Item icon={Siren} label="Report an emergency" danger to="/staff/emergency" />
        <Item icon={ClipboardList} label="Handover" note={latest && !latest.acknowledgedBy.some((a) => a.name === s.user.name) ? 'Not read yet' : undefined} to="/staff/handover" />
        <Item icon={Bell} label="Notifications" note={unread ? `${unread} unread` : undefined} to="/staff/notifications" />
        {changes.length ? <Item icon={GitCompareArrows} label="Unsent changes" note={conflicts ? `${plural(conflicts, 'decision')} needed` : `${changes.length} waiting`} to="/staff/changes" /> : null}
        {property?.phone ? <Item icon={Phone} label="Call reception" note={property.phone} onPress={() => void Linking.openURL(`tel:${property.phone.replace(/[^\d+]/g, '')}`)} /> : null}
      </Rows>
      {onSub ? <Section title="Property"><Panel><Row between gap={12}><T style={{ flex: 1 }}>{property?.name}</T><Button label="Switch" onPress={onSub} /></Row></Panel></Section> : null}
      <Section title="Settings">
        <Panel style={{ paddingVertical: 4 }}><PushToggle hint="Your tasks, emergencies and guest replies" /></Panel>
        <AppSettings />
        <Rows><Item icon={KeySquare} label="Change password" to="/staff/password" /></Rows>
      </Section>
      <Button block size="lg" icon={LogOut} label="Sign out" onPress={() => void leave()} />
      {sheet}
    </Screen>
  );
}
function Item({ icon: Icon, label, note, danger, to, onPress }: { icon: LucideIcon; label: string; note?: string; danger?: boolean; to?: Href; onPress?: () => void }) {
  const c = useC(); const router = useRouter();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={note ? `${label}, ${note}` : label} onPress={() => { haptic.tap(); if (to) router.push(to); else onPress?.(); }} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 58, paddingHorizontal: 16, paddingVertical: 8, backgroundColor: pressed ? c.surface2 : undefined })}>
      <Icon size={22} color={danger ? c.bad : c.text2} /><T weight="semi" tone={danger ? 'bad' : 'text'} style={{ flex: 1 }}>{label}</T>{note ? <T size={14} tone="text2">{note}</T> : null}<View>{to ? <ChevronRight size={20} color={c.text2} /> : null}</View>
    </Pressable>
  );
}
