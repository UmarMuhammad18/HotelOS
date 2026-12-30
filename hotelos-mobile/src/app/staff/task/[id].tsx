import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowRightLeft, Check, CircleDot, MessageSquareText, Play, Plus, RotateCcw, Siren, TriangleAlert, User, UserPlus, type LucideIcon } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { api } from '../../../lib/api';
import { changeTask, mergeIntoCache, useWithChanges } from '../../../lib/changes';
import { onlineStore } from '../../../lib/connection';
import { departmentLabel, due, plural, statusLabel, when } from '../../../lib/format';
import { haptic } from '../../../lib/haptics';
import { useApi, useSend } from '../../../lib/query';
import { fromSaved } from '../../../lib/saved';
import { useProperty, useSession } from '../../../lib/session';
import type { StaffMember, Task, TaskEvent } from '../../../lib/types';
import { useC } from '../../../theme';
import { Button, Field, H1, Notice, Panel, Row, Section, T, Tag } from '../../../ui/base';
import { confirm, ErrorState, Sheet, Skeleton, toast } from '../../../ui/feedback';
import { Screen } from '../../../ui/screen';
import { finishTask, isActive, isLate, PriorityTag, RoomMark, startTask } from '../../../ui/tasks';

type Detail = Task & { events?: TaskEvent[] };

export default function TaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>(); const router = useRouter(); const me = useSession()!.user; const tz = useProperty()?.timezone;
  const q = useApi<Detail>(`/tasks/${encodeURIComponent(id)}`); const online = onlineStore.use();
  const saved = useMemo(() => q.data ? null : fromSaved<Task>('tasks', id), [q.data, id]);
  const base: Detail | undefined = q.data ?? saved?.item;
  const task = useWithChanges('task', useMemo(() => base ? [base] : undefined, [base]))?.[0] as Detail | undefined;
  const [assigning, setAssigning] = useState(false); const [noting, setNoting] = useState(false);
  const patch = useSend((body: Record<string, unknown>) => api<Task>(`/tasks/${encodeURIComponent(id)}`, { method: 'PATCH', body }).then((t) => { mergeIntoCache('task', t); return t; }), ['tasks', 'rooms', 'overview']);
  const assign = (who: { id: string; name: string } | null) => patch.mutate({ assigneeId: who?.id ?? null }, {
    onSuccess: () => { haptic.done(); setAssigning(false); toast(!who ? 'Nobody has this task now' : who.id === me.id ? 'This task is yours' : `Assigned to ${who.name}`); }, onError: (e) => toast.error(e),
  });

  if (!task) return <Screen title="Task" back updatedAt={undefined}>{q.error ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : <Skeleton height={120} count={3} />}</Screen>;
  const active = isActive(task); const mine = task.assignee?.id === me.id; const late = isLate(task); const going = task.status === 'in_progress';
  const cancel = async () => { if (await confirm({ title: 'Cancel this task?', body: 'Use this when the work is no longer needed. It stays in the history.', action: 'Cancel task', danger: true, cancel: 'Keep it' })) { const undo = changeTask(task, 'cancelled', 'Cancel'); toast('Task cancelled', { label: 'Undo', run: undo }); } };
  const reopen = () => { haptic.press(); const undo = changeTask(task, task.assignee ? 'assigned' : 'open', 'Reopen'); toast('Task reopened', { label: 'Undo', run: undo }); };

  return (
    <Screen back title={task.ref} updatedAt={q.dataUpdatedAt || saved?.at} refresh={q.refetch}
      footer={active ? <Row gap={10}>
        {going ? <Button size="xl" variant="primary" icon={Check} label="Finish" style={{ flex: 1 }} onPress={() => finishTask(task)} /> : <Button size="xl" variant="primary" icon={Play} label={task.assignee && !mine ? 'Take over and start' : 'Start'} style={{ flex: 1 }} onPress={() => startTask(task)} />}
        {!going && task.assignee && mine ? <Button size="xl" icon={Check} label="Finish" onPress={() => finishTask(task)} /> : null}
      </Row> : <Button block size="lg" icon={RotateCcw} label="Reopen task" onPress={reopen} />}>
      <View style={{ gap: 14 }}>
        <Row gap={14} style={{ alignItems: 'flex-start' }}><RoomMark task={task} /><H1 size={22} style={{ flex: 1 }}>{task.title}</H1></Row>
        <Row wrap gap={8}><Tag tone={task.status === 'done' ? 'ok' : going ? 'info' : 'idle'}>{statusLabel[task.status]}</Tag><PriorityTag task={task} /><Tag>{departmentLabel[task.department]}</Tag></Row>
        {task.description && task.description !== task.title ? <T>{task.description}</T> : null}
        {late && task.dueAt ? <Notice tone="bad" icon={TriangleAlert} title={`This task is ${due(task.dueAt)}`}>{task.assignee ? undefined : 'Nobody has it yet.'}</Notice> : null}
      </View>

      <Panel style={{ gap: 0, paddingVertical: 4 }}>
        {task.roomId && task.roomNumber ? <Info label="Room" value={task.roomNumber} onPress={() => router.push(`/staff/room/${task.roomId}`)} /> : null}
        {task.guestName ? <Info label="Guest" value={task.guestName} /> : null}
        {task.dueAt && active ? <Info label="Due" value={`${when(task.dueAt, tz)}${late ? '' : `, ${due(task.dueAt)}`}`} bad={late} /> : null}
        <Info label="Raised" value={`${when(task.createdAt, tz)}, ${{ guest: 'by the guest', staff: 'by the team', ai: 'from a guest message', predicted: 'suggested by HotelOS', system: 'automatically' }[task.source]}`} />
        <Info label="With" value={mine ? 'You' : task.assignee?.name ?? 'Nobody yet'} last />
        {active ? <Row wrap gap={8} style={{ paddingVertical: 10 }}>
          {!mine ? <Button label="Take it myself" icon={User} disabled={patch.isPending || !online} onPress={() => assign({ id: me.id, name: me.name })} /> : null}
          <Button label={task.assignee ? 'Pass it on' : 'Assign'} accessibilityLabel={task.assignee ? 'Pass it to someone else' : 'Assign to someone'} icon={task.assignee ? ArrowRightLeft : UserPlus} disabled={patch.isPending || !online} onPress={() => setAssigning(true)} />
          {!online ? <T size={14} tone="text2">Assigning needs a connection. You can still start and finish.</T> : null}
        </Row> : null}
      </Panel>

      <Section title="What's happened" side={<Button label="Add note" icon={Plus} variant="quiet" style={{ marginRight: -14 }} disabled={!online} onPress={() => setNoting(true)} />}>
        {task.events ? <Timeline events={task.events} tz={tz} /> : q.error ? <T tone="text2">The history isn't saved on this phone. It appears when you're back online.</T> : <Skeleton height={54} count={3} />}
      </Section>
      {active ? <Button variant="quiet" label="Cancel this task" onPress={() => void cancel()} style={{ alignSelf: 'center' }} /> : null}

      <AssignSheet open={assigning} onClose={() => setAssigning(false)} task={task} busy={patch.isPending} onPick={assign} />
      <NoteSheet open={noting} onClose={() => setNoting(false)} id={task.id} />
    </Screen>
  );
}

function Info({ label, value, onPress, bad, last }: { label: string; value: string; onPress?: () => void; bad?: boolean; last?: boolean }) {
  const c = useC();
  const row = <Row gap={16} between style={{ minHeight: 46, paddingVertical: 8, borderBottomWidth: last ? 0 : 1, borderBottomColor: c.line, alignItems: 'flex-start' }}><T tone="text2">{label}</T><T weight="semi" tone={bad ? 'bad' : onPress ? 'brand' : 'text'} style={[{ flexShrink: 1, textAlign: 'right' }, onPress && { textDecorationLine: 'underline' }]}>{value}</T></Row>;
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel={`${label} ${value}, open`} onPress={() => { haptic.tap(); onPress(); }}>{row}</Pressable> : <View accessible accessibilityLabel={`${label}: ${value}`}>{row}</View>;
}

const eventIcon: Record<TaskEvent['kind'], LucideIcon> = { created: Plus, status: CircleDot, assigned: User, note: MessageSquareText, escalated: Siren };
function Timeline({ events, tz }: { events: TaskEvent[]; tz?: string }) {
  const c = useC(); const list = [...events].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (!list.length) return <T tone="text2">Nothing recorded yet.</T>;
  return (
    <View>
      {list.map((e, i) => {
        const Icon = eventIcon[e.kind] ?? CircleDot; const alarm = e.kind === 'escalated';
        return (
          <Row key={e.id} gap={12} style={{ alignItems: 'stretch' }}>
            <View style={{ width: 32, alignItems: 'center' }}><View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: alarm ? c.badSoft : e.kind === 'note' ? c.brandSoft : c.surface2, alignItems: 'center', justifyContent: 'center' }}><Icon size={16} color={alarm ? c.bad : e.kind === 'note' ? c.onBrandSoft : c.text2} /></View>{i < list.length - 1 ? <View style={{ flex: 1, width: 2, backgroundColor: c.line }} /> : null}</View>
            <View accessible accessibilityLabel={`${e.text}. ${e.actor}, ${when(e.createdAt, tz)}`} style={{ flex: 1, paddingBottom: 18, paddingTop: 4, gap: 1 }}><T weight={e.kind === 'note' || alarm ? 'medium' : 'regular'}>{e.text}</T><T size={14} tone="text2">{`${e.actor}, ${when(e.createdAt, tz)}`}</T></View>
          </Row>
        );
      })}
    </View>
  );
}

function AssignSheet({ open, onClose, task, busy, onPick }: { open: boolean; onClose: () => void; task: Task; busy: boolean; onPick: (who: { id: string; name: string } | null) => void }) {
  const q = useApi<StaffMember[]>('/staff', undefined, open); const c = useC(); const [everyone, setEveryone] = useState(false);
  const all = [...(q.data ?? [])].filter((p) => p.id !== task.assignee?.id).sort((a, b) => Number(b.onShift) - Number(a.onShift) || a.openTasks - b.openTasks || a.name.localeCompare(b.name));
  const near = all.filter((p) => p.department === task.department); const list = everyone || !near.length ? all : near;
  return (
    <Sheet open={open} onClose={onClose} title="Who should do this?">
      {!q.data ? q.error ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : <Skeleton height={60} count={4} /> : <>
        <View>{list.map((p, i) => (
          <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={`${p.name}, ${p.onShift ? 'on shift' : 'off shift'}, ${plural(p.openTasks, 'open task')}`} disabled={busy} onPress={() => onPick(p)} style={({ pressed }) => ({ minHeight: 60, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: i ? 1 : 0, borderTopColor: c.line, opacity: pressed || busy ? 0.6 : 1 })}>
            <View style={{ flex: 1 }}><T weight="semi">{p.name}</T><T size={14} tone="text2">{[p.department ? departmentLabel[p.department] : 'Management', plural(p.openTasks, 'open task')].join(', ')}</T></View>
            <Tag tone={p.onShift ? 'ok' : 'idle'}>{p.onShift ? 'On shift' : 'Off shift'}</Tag>
          </Pressable>
        ))}{!list.length ? <T tone="text2">There is nobody else to give this to.</T> : null}</View>
        {!everyone && near.length > 0 && near.length < all.length ? <Button block label="Show every department" onPress={() => setEveryone(true)} /> : null}
        {task.assignee ? <Button block variant="quiet" label={`Take it off ${task.assignee.name}`} disabled={busy} onPress={() => onPick(null)} /> : null}
      </>}
    </Sheet>
  );
}

function NoteSheet({ open, onClose, id }: { open: boolean; onClose: () => void; id: string }) {
  const [text, setText] = useState('');
  const send = useSend((t: string) => api<TaskEvent>(`/tasks/${encodeURIComponent(id)}/notes`, { body: { text: t } }), ['tasks']);
  return (
    <Sheet open={open} onClose={onClose} title="Add a note">
      <Field label="Note for the team" hint="Guests never see these notes." multiline autoFocus value={text} onChangeText={setText} maxLength={1000} error={send.error ? send.error.message : null} />
      <Button block size="lg" variant="primary" label="Save note" busy={send.isPending} disabled={!text.trim()} onPress={() => send.mutate(text.trim(), { onSuccess: () => { haptic.done(); setText(''); onClose(); toast('Note saved'); } })} />
    </Sheet>
  );
}
