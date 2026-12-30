import { Stack, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { api } from '../../lib/api';
import { onlineStore } from '../../lib/connection';
import { useApi } from '../../lib/query';
import { setBadge } from '../../lib/push';
import { queryClient } from '../../lib/query';
import { useSession } from '../../lib/session';
import type { Notification } from '../../lib/types';
import { useC } from '../../theme';

export const unstable_settings = { initialRouteName: '(tabs)' };

/** Loads what someone needs on a corridor with no signal, before they get there. */
function useReadyForOffline() {
  const s = useSession(); const online = onlineStore.use();
  const user = s?.user.id; const property = s?.propertyId;
  useEffect(() => {
    if (!online || !user) return;
    const keep = (path: string) => queryClient.prefetchQuery({ queryKey: [path.split('/')[1], path, user, property ?? null, null], queryFn: () => api(path), staleTime: 60_000 });
    const later = setTimeout(() => ['/tasks', '/rooms', '/staff', '/inbox', '/handover'].forEach((p) => void keep(p)), 800);
    return () => clearTimeout(later);
  }, [online, user, property]);
}

export default function StaffLayout() {
  const c = useC(); useReadyForOffline();
  const unread = useApi<Notification[]>('/notifications').data?.filter((n) => !n.read).length ?? 0;
  useEffect(() => { void setBadge(unread); }, [unread]);
  const router = useRouter(); const mustChange = !!useSession()?.user.mustChangePassword;
  useEffect(() => { if (mustChange) { const t = setTimeout(() => router.push('/staff/password'), 300); return () => clearTimeout(t); } }, [mustChange, router]);
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="task/new" options={{ presentation: 'modal' }} />
      <Stack.Screen name="emergency" options={{ presentation: 'modal' }} />
    </Stack>
  );
}
