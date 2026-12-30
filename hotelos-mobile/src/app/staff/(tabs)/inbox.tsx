import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { ago, plural } from '../../../lib/format';
import { haptic } from '../../../lib/haptics';
import { useApi } from '../../../lib/query';
import type { Thread } from '../../../lib/types';
import { useC } from '../../../theme';
import { Row, Rows, T, Tag } from '../../../ui/base';
import { Empty, ErrorState, Skeleton } from '../../../ui/feedback';
import { RoomKey } from '../../../ui/rack';
import { Screen } from '../../../ui/screen';
import { StaffActions, usePropertySwitch } from '../../../ui/staff';

export default function Inbox() {
  const router = useRouter(); const c = useC(); const q = useApi<Thread[]>('/inbox'); const { sheet, ...property } = usePropertySwitch();
  const threads = [...(q.data ?? [])].sort((a, b) => Number(b.unread > 0) - Number(a.unread > 0) || (b.lastMessage?.createdAt ?? '').localeCompare(a.lastMessage?.createdAt ?? ''));
  return (
    <Screen title="Inbox" {...property} actions={<StaffActions />} updatedAt={q.dataUpdatedAt || undefined} refresh={q.refetch}>
      {!q.data ? q.error ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : <Skeleton height={82} count={6} />
        : !threads.length ? <Empty title="No messages">When a guest writes from their room, the conversation appears here.</Empty>
          : <Rows>{threads.map((t) => (
            <Pressable key={t.stayId} accessibilityRole="button" onPress={() => { haptic.tap(); router.push(`/staff/thread/${t.stayId}`); }} style={({ pressed }) => ({ padding: 12, opacity: pressed ? 0.6 : 1 })}
              accessibilityLabel={[t.guestName, t.roomNumber && `room ${t.roomNumber}`, t.unread ? `${plural(t.unread, 'unread message')}` : null, t.lastMessage?.text].filter(Boolean).join(', ')}>
              <Row gap={12}>
                <RoomKey number={t.roomNumber} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Row between><Row gap={8} style={{ flexShrink: 1 }}><T weight={t.unread ? 'bold' : 'semi'} numberOfLines={1} style={{ flexShrink: 1 }}>{t.guestName}</T>{t.vip ? <Tag tone="brand">VIP</Tag> : null}</Row>{t.lastMessage ? <T size={13} tone="text2">{ago(t.lastMessage.createdAt)}</T> : null}</Row>
                  <Row gap={8}><T size={14} tone={t.unread ? 'text' : 'text2'} weight={t.unread ? 'medium' : 'regular'} numberOfLines={2} style={{ flex: 1 }}>{t.lastMessage ? `${t.lastMessage.author === 'guest' ? '' : t.lastMessage.author === 'assistant' ? 'Automatic reply: ' : 'Hotel: '}${t.lastMessage.text}` : 'No messages yet'}</T>
                    {t.unread ? <View style={{ minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 6, backgroundColor: c.brand, alignItems: 'center', justifyContent: 'center' }}><T size={13} weight="bold" colour={c.onBrand} maxFontSizeMultiplier={1.1}>{t.unread}</T></View> : null}</Row>
                </View>
              </Row>
            </Pressable>
          ))}</Rows>}
      {sheet}
    </Screen>
  );
}
