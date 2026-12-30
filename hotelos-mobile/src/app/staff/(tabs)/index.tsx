import { Redirect, useRouter } from 'expo-router';
import { Check, ChevronRight, X } from 'lucide-react-native';
import { Pressable, View } from 'react-native';
import { api } from '../../../lib/api';
import { useWithChanges } from '../../../lib/changes';
import { departmentLabel, plural } from '../../../lib/format';
import { haptic } from '../../../lib/haptics';
import { useApi, useSend } from '../../../lib/query';
import { useSession } from '../../../lib/session';
import type { Overview, Room, Suggestion, Task } from '../../../lib/types';
import { useC } from '../../../theme';
import { Button, Panel, Row, Rows, Section, T } from '../../../ui/base';
import { ErrorState, Skeleton, toast } from '../../../ui/feedback';
import { OfferPush } from '../../../ui/offer-push';
import { MiniRack, RoomKey } from '../../../ui/rack';
import { Screen } from '../../../ui/screen';
import { ConflictNotice, StaffActions, usePropertySwitch } from '../../../ui/staff';
import { isActive, TaskRow } from '../../../ui/tasks';

export default function Today() {
  const s = useSession();
  return s?.user.role === 'staff' ? <Redirect href="/staff/shift" /> : <ManagerToday />;
}

function ManagerToday() {
  const q = useApi<Overview>('/overview'); const rooms = useApi<Room[]>('/rooms'); const sug = useApi<Suggestion[]>('/suggestions', { status: 'pending' });
  const { sheet, ...property } = usePropertySwitch();
  const roomList = useWithChanges('room', rooms.data);
  const attention = useWithChanges('task', q.data?.needsAttention)?.filter(isActive);
  const o = q.data;
  return (
    <Screen title="Today" {...property} actions={<StaffActions />} updatedAt={q.dataUpdatedAt || undefined} refresh={() => Promise.all([q.refetch(), rooms.refetch(), sug.refetch()])}>
      <ConflictNotice />
      {!o ? q.error ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : <Skeleton height={150} count={3} /> : <>
        <Occupancy o={o} rooms={roomList} />
        <OfferPush why="Emergencies, late tasks and guest messages reach you even when the app is closed. You can turn this off at any time." />
        <Section title={attention?.length ? 'Needs attention' : 'Nothing needs attention'}>
          {attention?.length ? <Rows>{attention.map((t: Task) => <TaskRow key={t.id} task={t} showDepartment action={false} />)}</Rows> : <T tone="text2">No emergencies and nothing late. New problems appear here first.</T>}
        </Section>
        <Suggestions list={sug.data} error={sug.error} retry={() => void sug.refetch()} />
      </>}
      {sheet}
    </Screen>
  );
}

function Occupancy({ o, rooms }: { o: Overview; rooms?: Room[] }) {
  const router = useRouter(); const c = useC();
  const { occupied, total } = o.occupancy;
  return (
    <Panel style={{ gap: 16 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${occupied} of ${total} rooms occupied. Open the key rack`} onPress={() => { haptic.tap(); router.push('/staff/rooms'); }} style={{ gap: 14 }}>
        <Row between style={{ alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}><T size={36} weight="bold" tabular>{total ? `${Math.round((occupied / total) * 100)}%` : '0%'}</T><T tone="text2">{`${occupied} of ${total} rooms occupied`}</T></View>
          <ChevronRight size={22} color={c.text2} />
        </Row>
        {rooms?.length ? <MiniRack rooms={rooms} /> : null}
      </Pressable>
      <View style={{ borderTopWidth: 1, borderTopColor: c.line, paddingTop: 4 }}>
        <Fact label="Arrivals checked in" value={`${o.arrivals.checkedIn} of ${o.arrivals.expected}`} />
        <Fact label="Departures checked out" value={`${o.departures.checkedOut} of ${o.departures.expected}`} />
        <Fact label="Rooms ready to sell" value={String(o.rooms.ready)} />
        <Fact label="Rooms to clean" value={String(o.rooms.dirty + o.rooms.cleaning)} />
        <Fact label="Tasks overdue" value={`${o.tasks.overdue} of ${o.tasks.active}`} bad={o.tasks.overdue > 0} onPress={() => router.push('/staff/shift?view=everyone')} />
      </View>
    </Panel>
  );
}
function Fact({ label, value, bad, onPress }: { label: string; value: string; bad?: boolean; onPress?: () => void }) {
  const c = useC();
  const body = <Row between style={{ minHeight: 40 }}><T tone="text2" style={{ flexShrink: 1 }}>{label}</T><Row gap={4}><T weight="bold" tabular tone={bad ? 'bad' : 'text'}>{value}</T>{onPress ? <ChevronRight size={18} color={c.text2} /> : null}</Row></Row>;
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} hitSlop={2} onPress={() => { haptic.tap(); onPress(); }}>{body}</Pressable> : <View accessible accessibilityLabel={`${label}: ${value}`}>{body}</View>;
}

function Suggestions({ list, error, retry }: { list?: Suggestion[]; error: unknown; retry: () => void }) {
  const router = useRouter();
  const send = useSend(({ id, verb }: { id: string; verb: 'accept' | 'dismiss' }) => api<{ suggestion: Suggestion; task?: Task }>(`/suggestions/${id}/${verb}`, { method: 'POST' }), ['suggestions', 'overview', 'tasks']);
  const act = (g: Suggestion, verb: 'accept' | 'dismiss') => send.mutate({ id: g.id, verb }, {
    onSuccess: (r) => { haptic.done(); const id = r.task?.id; if (verb === 'accept') toast(`Task created for ${departmentLabel[g.department].toLowerCase()}`, id ? { label: 'Open', run: () => router.push(`/staff/task/${id}`) } : undefined); else toast('Suggestion dismissed'); },
    onError: (e) => toast.error(e),
  });
  const pending = list?.filter((g) => g.status === 'pending') ?? [];
  if (!list) return <Section title="Suggested">{error ? <ErrorState error={error} retry={retry} /> : <Skeleton height={130} />}</Section>;
  if (!pending.length) return <Section title="No suggestions waiting"><T tone="text2">When HotelOS spots something worth doing for a guest or a room, it asks here first.</T></Section>;
  return (
    <Section title={plural(pending.length, 'suggestion')}>
      <Rows>{pending.map((g) => {
        const busy = send.isPending && send.variables?.id === g.id;
        return (
          <View key={g.id} style={{ padding: 14, gap: 12 }}>
            <Row gap={12} style={{ alignItems: 'flex-start' }}>
              {g.roomNumber ? <RoomKey number={g.roomNumber} /> : null}
              <View style={{ flex: 1, gap: 3 }}><T weight="semi">{g.title}</T><T size={14} tone="text2">{g.reason}</T><T size={14} tone="text2">{[departmentLabel[g.department], g.guestName].filter(Boolean).join(', ')}</T></View>
            </Row>
            <Row gap={8}>
              <Button label="Create task" accessibilityLabel={`Create task: ${g.title}`} icon={Check} variant="primary" style={{ flex: 1 }} disabled={busy} busy={busy && send.variables?.verb === 'accept'} onPress={() => act(g, 'accept')} />
              <Button label="Dismiss" accessibilityLabel={`Dismiss: ${g.title}`} icon={X} style={{ flex: 1 }} disabled={busy} busy={busy && send.variables?.verb === 'dismiss'} onPress={() => act(g, 'dismiss')} />
            </Row>
          </View>
        );
      })}</Rows>
    </Section>
  );
}
