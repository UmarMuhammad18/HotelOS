import { useLocalSearchParams, useRouter } from 'expo-router';
import { BadgeCheck, BellOff, BrushCleaning, Check, Timer, TriangleAlert, Wrench, type LucideIcon } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { api } from '../../../lib/api';
import { changeRoom, mergeIntoCache, useWithChanges } from '../../../lib/changes';
import { onlineStore } from '../../../lib/connection';
import { ago, day, housekeepingLabel, roomTypeLabel } from '../../../lib/format';
import { haptic } from '../../../lib/haptics';
import { useApi, useSend } from '../../../lib/query';
import { roomState, roomStateLabel } from '../../../lib/rooms';
import { fromSaved } from '../../../lib/saved';
import type { Housekeeping, Room, Task } from '../../../lib/types';
import { radius, useC } from '../../../theme';
import { Button, Field, H1, Notice, Panel, Row, Rows, Section, T, Tag, Toggle } from '../../../ui/base';
import { ErrorState, Sheet, Skeleton, toast } from '../../../ui/feedback';
import { RoomKey } from '../../../ui/rack';
import { Screen } from '../../../ui/screen';
import { byUrgency, isActive, TaskRow } from '../../../ui/tasks';

type Detail = Room & { tasks?: Task[] };
const steps: { to: Housekeeping; label: string; icon: LucideIcon }[] = [
  { to: 'dirty', label: 'Needs cleaning', icon: BrushCleaning }, { to: 'cleaning', label: 'Cleaning now', icon: Timer }, { to: 'clean', label: 'Clean', icon: Check }, { to: 'inspected', label: 'Inspected', icon: BadgeCheck },
];
const next: Record<Housekeeping, Housekeeping | null> = { dirty: 'cleaning', cleaning: 'clean', clean: 'inspected', inspected: null };

export default function RoomScreen() {
  const { id } = useLocalSearchParams<{ id: string }>(); const router = useRouter(); const online = onlineStore.use();
  const q = useApi<Detail>(`/rooms/${encodeURIComponent(id)}`);
  const saved = useMemo(() => q.data ? null : fromSaved<Room>('rooms', id), [q.data, id]);
  const base: Detail | undefined = q.data ?? saved?.item;
  const room = useWithChanges('room', useMemo(() => base ? [base] : undefined, [base]))?.[0] as Detail | undefined;
  const tasks = useWithChanges('task', room?.tasks)?.filter(isActive).sort(byUrgency);
  const [closing, setClosing] = useState(false); const [reason, setReason] = useState('');
  const patch = useSend((body: Record<string, unknown>) => api<Room>(`/rooms/${encodeURIComponent(id)}`, { method: 'PATCH', body }).then((r) => { mergeIntoCache('room', r); return r; }), ['rooms', 'overview']);
  if (!room) return <Screen title="Room" back>{q.error ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : <Skeleton height={120} count={3} />}</Screen>;

  const set = (to: Housekeeping) => { if (to === room.housekeeping) return; haptic.done(); const undo = changeRoom(room, to); toast(`Room ${room.number}: ${housekeepingLabel[to].toLowerCase()}`, { label: 'Undo', run: undo }); };
  const outOfOrder = (on: boolean) => {
    if (on) { setClosing(true); return; }
    patch.mutate({ outOfOrder: false }, { onSuccess: () => { haptic.done(); toast(`Room ${room.number} is back in use`); }, onError: (e) => toast.error(e) });
  };
  const state = roomState(room);
  return (
    <Screen back titleNode={
      <Row gap={14}>
        <RoomKey number={room.number} state={state} size="lg" />
        <View style={{ flex: 1 }}><H1 size={22} accessibilityLabel={`Room ${room.number}, ${roomStateLabel[state].toLowerCase()}`}>{roomStateLabel[state]}</H1><T tone="text2">{`${roomTypeLabel[room.type]}, floor ${room.floor}`}</T></View>
      </Row>
    } updatedAt={q.dataUpdatedAt || saved?.at} refresh={q.refetch}
      footer={<View style={{ gap: 8 }}><T size={14} weight="semi" tone="text2">Housekeeping</T><View accessibilityRole="radiogroup" accessibilityLabel="Housekeeping state" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{steps.map((s) => <Step key={s.to} {...s} on={room.housekeeping === s.to} suggested={next[room.housekeeping] === s.to} onPress={() => set(s.to)} />)}</View></View>}>
      {room.doNotDisturb ? <Notice tone="warn" icon={BellOff} title="Do not disturb is on">Don't knock or go in. Ask reception if it can't wait.</Notice> : null}
      {room.outOfOrder ? <Notice tone="bad" icon={Wrench} title="Out of order">{room.note || 'No reason has been given.'}</Notice> : room.note ? <Panel><T>{room.note}</T></Panel> : null}
      {room.guest || room.arrivingToday || room.departingToday || room.lastCleanedAt ? (
        <Panel>
          {room.guest ? <Row between><View style={{ flex: 1 }}><T weight="semi">{room.guest.name}</T><T size={14} tone="text2">{`Staying until ${day(room.guest.checkOut)}`}</T></View>{room.guest.vip ? <Tag tone="brand">VIP</Tag> : null}</Row> : null}
          {room.arrivingToday || room.departingToday ? <Row wrap>{room.departingToday ? <Tag tone="info">Leaving today</Tag> : null}{room.arrivingToday ? <Tag tone="info">Arriving today</Tag> : null}</Row> : null}
          {room.lastCleanedAt ? <T size={14} tone="text2">{`Last cleaned ${ago(room.lastCleanedAt)}`}</T> : null}
        </Panel>
      ) : null}
      <Section title={tasks?.length ? 'Open tasks' : undefined}>
        {tasks?.length ? <Rows>{tasks.map((t) => <TaskRow key={t.id} task={t} showDepartment />)}</Rows> : null}
        <Button block size="lg" icon={TriangleAlert} label="Report a problem" onPress={() => router.push(`/staff/task/new?roomId=${room.id}&report=1`)} />
        <Panel style={{ paddingVertical: 4 }}><Toggle label="Out of order" hint={online ? "Takes the room off sale until it's turned off" : 'Needs a connection'} value={room.outOfOrder} busy={patch.isPending || !online} onChange={outOfOrder} /></Panel>
      </Section>
      <Sheet open={closing} onClose={() => setClosing(false)} title={`Take ${room.number} out of order?`}>
        <T tone="text2">{room.guest ? `${room.guest.name} is staying in this room. Tell reception so they can be moved.` : "The room can't be given to a guest until someone puts it back in use."}</T>
        <Field label="Why?" hint="Shown to everyone who opens the room." value={reason} onChangeText={setReason} maxLength={300} />
        <Button block size="lg" variant="danger" label="Take out of order" busy={patch.isPending} disabled={!reason.trim()} onPress={() => patch.mutate({ outOfOrder: true, note: reason.trim() }, { onSuccess: () => { haptic.done(); setClosing(false); setReason(''); toast(`Room ${room.number} is out of order`); }, onError: (e) => { setClosing(false); toast.error(e); } })} />
      </Sheet>
    </Screen>
  );
}

function Step({ label, icon: Icon, on, suggested, onPress }: { label: string; icon: LucideIcon; on: boolean; suggested: boolean; onPress: () => void }) {
  const c = useC(); const ink = suggested ? c.onBrand : on ? c.onBrandSoft : c.text;
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => ({ flexBasis: '48%', flexGrow: 1, minHeight: 64, paddingHorizontal: 12, borderRadius: radius.md, borderWidth: on ? 2 : 1, borderColor: on ? c.brand : suggested ? c.brand : c.lineStrong, backgroundColor: suggested ? pressed ? c.brandPressed : c.brand : on ? c.brandSoft : pressed ? c.surface2 : c.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 })}>
      <Icon size={22} color={ink} /><T weight={on || suggested ? 'bold' : 'semi'} colour={ink} maxFontSizeMultiplier={1.4} style={{ flexShrink: 1 }}>{label}</T>
    </Pressable>
  );
}
