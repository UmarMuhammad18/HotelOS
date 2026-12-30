import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Pressable } from 'react-native';
import { api } from '../../../lib/api';
import { useApi, useSend } from '../../../lib/query';
import { onlineStore } from '../../../lib/connection';
import { useProperty } from '../../../lib/session';
import type { Message, Thread } from '../../../lib/types';
import { T } from '../../../ui/base';
import { Bubbles, Composer, useStickToEnd } from '../../../ui/conversation';
import { Empty, ErrorState, Skeleton, toast } from '../../../ui/feedback';
import { Screen } from '../../../ui/screen';

export default function ThreadScreen() {
  const { stayId } = useLocalSearchParams<{ stayId: string }>(); const router = useRouter(); const online = onlineStore.use(); const tz = useProperty()?.timezone;
  const path = `/inbox/${encodeURIComponent(stayId)}`;
  const q = useApi<{ thread: Thread; messages: Message[] }>(path); const qc = useQueryClient(); const stick = useStickToEnd();
  const send = useSend((text: string) => api<Message>(path, { body: { text } }), ['inbox', 'overview']);
  // Opening a thread marks it read on the server, so the list and badge need another look.
  const count = q.data?.messages.length;
  useEffect(() => { if (count !== undefined) void qc.invalidateQueries({ queryKey: ['inbox', '/inbox'] }); }, [count, qc]);
  const t = q.data?.thread;
  return (
    <Screen back title={t?.guestName ?? 'Conversation'} sub={t ? [t.roomNumber ? `Room ${t.roomNumber}` : 'No room yet', t.vip ? 'VIP' : null].filter(Boolean).join(', ') : undefined} updatedAt={q.dataUpdatedAt || undefined} {...stick}
      footer={t ? online ? <Composer label="Reply to the guest" busy={send.isPending} onSend={(text) => send.mutateAsync(text).catch((e) => { toast.error(e); throw e; })} /> : <T tone="text2" centre>Replies need a connection.</T> : undefined}>
      {!q.data ? q.error ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : <Skeleton height={60} count={5} />
        : q.data.messages.length ? <Bubbles side="hotel" tz={tz} messages={q.data.messages} renderTask={(id) => <Pressable accessibilityRole="link" hitSlop={10} onPress={() => router.push(`/staff/task/${id}`)}><T size={13} weight="semi" tone="brand" style={{ textDecorationLine: 'underline' }}>Open task</T></Pressable>} />
          : <Empty title="No messages yet">Write first if there's something this guest should know.</Empty>}
    </Screen>
  );
}
