import { Stack } from 'expo-router';
import { useEffect } from 'react';
import { api } from '../../lib/api';
import { onlineStore } from '../../lib/connection';
import { useApi } from '../../lib/query';
import { setBadge } from '../../lib/push';
import { queryClient } from '../../lib/query';
import { useSession } from '../../lib/session';
import type { Notification } from '../../lib/types';
import { useC } from '../../theme';
import Password from './password';

export const unstable_settings = { initialRouteName: '(tabs)' };

/** Loads what someone needs on a corridor with no signal, before they get there. */
function useReadyForOffline() {
  const s = useSession(); const online = onlineStore.use();
  const user = s?.user.id; const property = s?.propertyId;
  useEffect(() => {
    if (!online || !user || s?.user.mustChangePassword) return;
    const keep = (path: string) => queryClient.prefetchQuery({ queryKey: [path.split('/')[1], path, user, property ?? null, null], queryFn: () => api(path), staleTime: 60_000 });
    const later = setTimeout(() => ['/tasks', '/rooms', '/staff', '/inbox', '/handover'].forEach((p) => void keep(p)), 800);
    return () => clearTimeout(later);
  }, [online, user, property, s?.user.mustChangePassword]);
}

export default function StaffLayout() {
  const c = useC(); useReadyForOffline();
  const mustChange = !!useSession()?.user.mustChangePassword;
  const unread = useApi<Notification[]>('/notifications', undefined, !mustChange).data?.filter((n) => !n.read).length ?? 0;
  useEffect(() => { void setBadge(unread); }, [unread]);
  // Nothing else answers until a temporary password is replaced, so there is nowhere else to go.
  if (mustChange) return <Password />;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="task/new" options={{ presentation: 'modal' }} />
      <Stack.Screen name="emergency" options={{ presentation: 'modal' }} />
    </Stack>
  );
}
