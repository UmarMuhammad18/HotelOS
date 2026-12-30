import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { requestLabel } from '../../lib/format';
import { haptic } from '../../lib/haptics';
import { useApi } from '../../lib/query';
import type { GuestHome, RequestKind, Task } from '../../lib/types';
import { radius, useC } from '../../theme';
import { Rows, Section, T } from '../../ui/base';
import { Empty, ErrorState, Skeleton } from '../../ui/feedback';
import { requestIcon, requestKinds, RequestRow, RequestSheet, Serif } from '../../ui/guest';
import { Screen } from '../../ui/screen';

export default function Requests() {
  const q = useApi<Task[]>('/guest/requests'); const here = useApi<GuestHome>('/guest/stay').data?.stay.status === 'in_house'; const c = useC(); const [kind, setKind] = useState<RequestKind | null>(null);
  const list = [...(q.data ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)); const live = list.filter((t) => t.status !== 'done' && t.status !== 'cancelled'); const past = list.filter((t) => !live.includes(t));
  return (
    <Screen titleNode={<Serif>Requests</Serif>} updatedAt={q.dataUpdatedAt || undefined} refresh={q.refetch}>
      {!q.data ? q.error ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : <Skeleton height={96} count={3} />
        : live.length ? <Section title="In progress"><Rows>{live.map((t) => <RequestRow key={t.id} task={t} />)}</Rows></Section> : !past.length ? <Empty title="Nothing asked for yet">{here ? "Pick something below and you'll see here when it's on its way." : 'You can ask for things once you have checked in.'}</Empty> : null}
      {here ? <Section title="Ask for something"><Rows>{requestKinds.map((k) => { const Icon = requestIcon[k]; return <Pressable key={k} accessibilityRole="button" onPress={() => { haptic.tap(); setKind(k); }} style={({ pressed }) => ({ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, borderRadius: radius.md, opacity: pressed ? 0.6 : 1 })}><Icon size={21} color={c.brand} /><T weight="semi" style={{ flex: 1 }}>{requestLabel[k]}</T></Pressable>; })}</Rows></Section> : null}
      {past.length ? <Section title="Earlier"><Rows>{past.map((t) => <RequestRow key={t.id} task={t} />)}</Rows></Section> : null}
      <View><RequestSheet kind={kind} onClose={() => setKind(null)} /></View>
    </Screen>
  );
}
