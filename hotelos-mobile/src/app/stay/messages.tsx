import { useIsFocused, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Pressable } from 'react-native';
import { api } from '../../lib/api';
import { onlineStore } from '../../lib/connection';
import { useApi, useSend } from '../../lib/query';
import type { GuestHome, Message, Task } from '../../lib/types';
import { T } from '../../ui/base';
import { Bubbles, Composer, useStickToEnd } from '../../ui/conversation';
import { Empty, ErrorState, Skeleton, toast } from '../../ui/feedback';
import { Serif } from '../../ui/guest';
import { Screen } from '../../ui/screen';

export default function Messages() {
  const focused = useIsFocused(); const router = useRouter(); const qc = useQueryClient(); const online = onlineStore.use(); const stick = useStickToEnd();
  // Reading marks messages as read, so they're only fetched while this tab is open.
  const q = useApi<Message[]>('/guest/messages', undefined, focused); const home = useApi<GuestHome>('/guest/stay').data;
  const send = useSend((text: string) => api<{ messages: Message[]; task?: Task }>('/guest/messages', { body: { text } }), ['guest']);
  const count = q.data?.length;
  useEffect(() => { if (focused && count !== undefined) void qc.invalidateQueries({ queryKey: ['guest', '/guest/stay'] }); }, [focused, count, qc]);
  return (
    <Screen titleNode={<Serif>Messages</Serif>} sub={home?.property.name} updatedAt={q.dataUpdatedAt || undefined} {...stick}
      footer={online ? <Composer label="Write to the hotel" busy={send.isPending} onSend={(text) => send.mutateAsync(text).catch((e) => { toast.error(e); throw e; })} /> : <T tone="text2" centre>{home?.property.phone ? `You're offline. Call reception on ${home.property.phone}.` : "You're offline. Messages need a connection."}</T>}>
      {!q.data ? q.error ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : <Skeleton height={56} count={4} />
        : q.data.length ? <Bubbles side="guest" tz={home?.property.timezone} messages={q.data} renderTask={() => <Pressable accessibilityRole="link" hitSlop={10} onPress={() => router.push('/stay/requests')}><T size={13} weight="semi" tone="brand" style={{ textDecorationLine: 'underline' }}>See progress</T></Pressable>} />
          : <Empty title="Say hello">Ask for anything, in your own words and language. Reception sees every message.</Empty>}
    </Screen>
  );
}
