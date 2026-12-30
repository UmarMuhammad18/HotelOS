import { Tabs } from 'expo-router/js-tabs';
import { ClipboardCheck, KeyRound, Menu, MessagesSquare, Sun } from 'lucide-react-native';
import { changesStore } from '../../../lib/changes';
import { useApi } from '../../../lib/query';
import { useSession } from '../../../lib/session';
import type { Thread } from '../../../lib/types';
import { tabIcon, useTabOptions } from '../../../ui/tabs';

export default function StaffTabs() {
  const manages = useSession()?.user.role !== 'staff'; const options = useTabOptions();
  const unread = useApi<Thread[]>('/inbox').data?.reduce((n, t) => n + t.unread, 0) ?? 0;
  const conflicts = changesStore.use().filter((c) => c.conflict).length;
  return (
    <Tabs screenOptions={options}>
      <Tabs.Screen name="index" options={{ title: 'Today', href: manages ? undefined : null, tabBarIcon: tabIcon(Sun) }} />
      <Tabs.Screen name="shift" options={{ title: manages ? 'Tasks' : 'My shift', tabBarIcon: tabIcon(ClipboardCheck) }} />
      <Tabs.Screen name="rooms" options={{ title: 'Rooms', tabBarIcon: tabIcon(KeyRound) }} />
      <Tabs.Screen name="inbox" options={{ title: 'Inbox', tabBarIcon: tabIcon(MessagesSquare), tabBarBadge: unread || undefined }} />
      <Tabs.Screen name="more" options={{ title: 'More', tabBarIcon: tabIcon(Menu), tabBarBadge: conflicts || undefined }} />
    </Tabs>
  );
}
