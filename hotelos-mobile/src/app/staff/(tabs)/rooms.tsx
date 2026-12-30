import { useRouter } from 'expo-router';
import { Search } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useWithChanges } from '../../../lib/changes';
import { plural, roomTypeLabel } from '../../../lib/format';
import { haptic } from '../../../lib/haptics';
import { useApi } from '../../../lib/query';
import { byNumber, roomState, type RoomState } from '../../../lib/rooms';
import type { Room } from '../../../lib/types';
import { Field, IconButton, Row, Rows, Section, T } from '../../../ui/base';
import { Empty, ErrorState, Skeleton } from '../../../ui/feedback';
import { Rack, RackLegend, RoomKey } from '../../../ui/rack';
import { Screen } from '../../../ui/screen';
import { ConflictNotice, StaffActions, usePropertySwitch } from '../../../ui/staff';

export default function Rooms() {
  const router = useRouter(); const q = useApi<Room[]>('/rooms'); const rooms = useWithChanges('room', q.data);
  const [only, setOnly] = useState<RoomState | null>(null); const [find, setFind] = useState<string | null>(null);
  const { sheet, ...property } = usePropertySwitch();
  const open = (id: string) => router.push(`/staff/room/${id}`);
  const urgent = useMemo(() => rooms?.filter((r) => !r.outOfOrder && !r.occupied && r.arrivingToday && (r.housekeeping === 'dirty' || r.housekeeping === 'cleaning')).sort(byNumber) ?? [], [rooms]);
  const shown = rooms?.filter((r) => find ? r.number.startsWith(find.trim()) || !!r.guest?.name.toLowerCase().includes(find.trim().toLowerCase()) : only ? roomState(r) === only : false).sort(byNumber) ?? [];
  const listing = !!find || !!only;
  return (
    <Screen title="Rooms" {...property} actions={<><IconButton icon={Search} label={find === null ? 'Find a room' : 'Close search'} onPress={() => setFind(find === null ? '' : null)} /><StaffActions /></>} updatedAt={q.dataUpdatedAt || undefined} refresh={q.refetch}>
      <ConflictNotice />
      {!rooms ? q.error ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : <Skeleton height={56} count={6} />
        : !rooms.length ? <Empty title="No rooms yet">An administrator can import rooms from Settings in the web app.</Empty> : <>
          {find !== null ? <Field label="Room number or guest" autoFocus autoCorrect={false} value={find} onChangeText={setFind} returnKeyType="search" onSubmitEditing={() => { if (shown.length === 1) open(shown[0].id); }} /> : null}
          {!find ? <View style={{ gap: 16 }}><RackLegend rooms={rooms} only={only} onChange={setOnly} /><Rack rooms={rooms} only={only} onSelect={open} /></View> : null}
          {listing ? <Section title={plural(shown.length, 'room')}>{shown.length ? <RoomList rooms={shown} onOpen={open} /> : <T tone="text2">{find ? 'No room or guest matches that.' : 'No rooms are in this state right now.'}</T>}</Section>
            : urgent.length ? <Section title="Clean these first"><T tone="text2" size={14} style={{ marginTop: -6 }}>Guests arrive today and the room isn't ready.</T><RoomList rooms={urgent} onOpen={open} /></Section> : null}
        </>}
      {sheet}
    </Screen>
  );
}
function RoomList({ rooms, onOpen }: { rooms: Room[]; onOpen: (id: string) => void }) {
  return <Rows>{rooms.map((r) => (
    <Pressable key={r.id} accessibilityRole="button" onPress={() => { haptic.tap(); onOpen(r.id); }} style={({ pressed }) => ({ padding: 12, opacity: pressed ? 0.6 : 1 })}>
      <Row gap={12}><RoomKey number={r.number} state={roomState(r)} /><View style={{ flex: 1 }}><T weight="semi">{r.guest?.name ?? roomTypeLabel[r.type]}</T><T size={14} tone="text2">{[r.arrivingToday && 'Arriving today', r.departingToday && 'Leaving today', r.doNotDisturb && 'Do not disturb', r.openTasks > 0 && plural(r.openTasks, 'open task')].filter(Boolean).join(', ') || roomTypeLabel[r.type]}</T></View></Row>
    </Pressable>
  ))}</Rows>;
}
