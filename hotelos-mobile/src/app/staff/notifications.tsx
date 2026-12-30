import { useRouter } from 'expo-router';
import { ClipboardCheck, Info, MessageSquareText, Siren } from 'lucide-react-native';
import { Pressable, View } from 'react-native';
import { api } from '../../lib/api';
import { ago } from '../../lib/format';
import { haptic } from '../../lib/haptics';
import { toScreen } from '../../lib/links';
import { useApi, useSend } from '../../lib/query';
import type { Notification } from '../../lib/types';
import { useC } from '../../theme';
import { Button, Row, Rows, T } from '../../ui/base';
import { Empty, ErrorState, Skeleton, toast } from '../../ui/feedback';
import { Screen } from '../../ui/screen';

const icons = { task: ClipboardCheck, message: MessageSquareText, alert: Siren, info: Info };

export default function Notifications() {
  const q = useApi<Notification[]>('/notifications'); const router = useRouter(); const c = useC();
  const read = useSend((ids?: string[]) => api('/notifications/read', { body: ids ? { ids } : {} }), ['notifications']);
  const list = [...(q.data ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)); const unread = list.some((n) => !n.read);
  const open = (n: Notification) => { haptic.tap(); if (!n.read) read.mutate([n.id]); if (n.link) router.push(toScreen(n.link, 'staff') as never); };
  return (
    <Screen back title="Notifications" updatedAt={q.dataUpdatedAt || undefined} refresh={q.refetch} actions={unread ? <Button variant="quiet" label="Mark all read" busy={read.isPending && !read.variables} onPress={() => read.mutate(undefined, { onError: (e) => toast.error(e) })} /> : undefined}>
      {!q.data ? q.error ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : <Skeleton height={76} count={5} />
        : !list.length ? <Empty title="Nothing new">Tasks assigned to you, emergencies and guest replies appear here.</Empty>
          : <Rows>{list.map((n) => {
            const Icon = icons[n.kind] ?? Info;
            return (
              <Pressable key={n.id} accessibilityRole="button" accessibilityLabel={`${n.read ? '' : 'Unread. '}${n.title}. ${n.body}. ${ago(n.createdAt)}`} onPress={() => open(n)} style={({ pressed }) => ({ padding: 14, opacity: pressed ? 0.6 : 1 })}>
                <Row gap={12} style={{ alignItems: 'flex-start' }}>
                  <Icon size={21} color={n.kind === 'alert' ? c.bad : c.text2} style={{ marginTop: 2 }} />
                  <View style={{ flex: 1, gap: 2 }}><T weight={n.read ? 'medium' : 'bold'}>{n.title}</T>{n.body ? <T size={14} tone="text2">{n.body}</T> : null}<T size={13} tone="text2">{ago(n.createdAt)}</T></View>
                  {n.read ? null : <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.brand, marginTop: 7 }} />}
                </Row>
              </Pressable>
            );
          })}</Rows>}
    </Screen>
  );
}
