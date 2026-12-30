import { Check, Flag, PenLine } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import { api } from '../../lib/api';
import { onlineStore } from '../../lib/connection';
import { useWithChanges } from '../../lib/changes';
import { plural, when } from '../../lib/format';
import { haptic } from '../../lib/haptics';
import { useApi, useSend } from '../../lib/query';
import { useProperty, useSession } from '../../lib/session';
import type { Handover } from '../../lib/types';
import { useC } from '../../theme';
import { Button, Field, Row, Rows, Section, T, Tag } from '../../ui/base';
import { Empty, ErrorState, Sheet, Skeleton, toast } from '../../ui/feedback';
import { RoomKey } from '../../ui/rack';
import { Screen } from '../../ui/screen';
import { TaskRow } from '../../ui/tasks';

const shiftName = { morning: 'Morning', afternoon: 'Afternoon', night: 'Night' };

export default function HandoverScreen() {
  const q = useApi<Handover[]>('/handover'); const me = useSession()!.user; const tz = useProperty()?.timezone; const online = onlineStore.use(); const c = useC();
  const [open, setOpen] = useState<string | null>(null); const [writing, setWriting] = useState(false); const [note, setNote] = useState('');
  const ack = useSend((id: string) => api<Handover>(`/handover/${id}/acknowledge`, { method: 'POST' }), ['handover']);
  const write = useSend((n: string) => api<Handover>('/handover', { body: { note: n || undefined } }), ['handover']);
  const list = q.data ?? []; const h = list.find((x) => x.id === open) ?? list[0];
  const tasks = useWithChanges('task', h?.openTasks) ?? [];
  const read = !!h?.acknowledgedBy.some((a) => a.name === me.name);
  return (
    <Screen back title="Handover" updatedAt={q.dataUpdatedAt || undefined} refresh={q.refetch}
      footer={h && !read ? <Button block size="xl" variant="primary" icon={Check} label="I've read this" busy={ack.isPending} disabled={!online} onPress={() => ack.mutate(h.id, { onSuccess: () => { haptic.done(); toast('Marked as read. Have a good shift.'); }, onError: (e) => toast.error(e) })} /> : undefined}>
      {!q.data ? q.error ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : <Skeleton height={140} count={3} /> : !h ? <Empty title="No handovers yet" action={<Button variant="primary" label="Write the first one" disabled={!online} onPress={() => setWriting(true)} />}>HotelOS gathers open tasks, arrivals and room flags. You add what only you know.</Empty> : <>
        <View style={{ gap: 14 }}>
          <View style={{ gap: 2 }}><T size={22} weight="bold" accessibilityRole="header">{`${shiftName[h.shift]} shift`}</T><T tone="text2">{`${when(h.createdAt, tz)}, by ${h.createdBy}`}</T></View>
          <T style={{ lineHeight: 25 }}>{h.narrative}</T>
          {h.note ? <View style={{ borderLeftWidth: 4, borderLeftColor: c.brand, paddingLeft: 14, gap: 2 }}><T size={14} weight="semi" tone="text2">{`Note from ${h.createdBy}`}</T><T>{h.note}</T></View> : null}
          {h.acknowledgedBy.length ? <T size={14} tone="text2">{`Read by ${h.acknowledgedBy.map((a) => a.name === me.name ? 'you' : a.name).join(', ')}.`}</T> : null}
        </View>
        {h.flags.length ? <Section title="Watch out for"><Rows>{h.flags.map((f, i) => <Row key={i} gap={12} style={{ padding: 12 }}>{f.roomNumber ? <RoomKey number={f.roomNumber} /> : <View style={{ width: 50, alignItems: 'center' }}><Flag size={20} color={c.warn} /></View>}<T style={{ flex: 1 }}>{f.text}</T></Row>)}</Rows></Section> : null}
        {h.arrivals.length ? <Section title={plural(h.arrivals.length, 'arrival')}><Rows>{h.arrivals.map((a, i) => <Row key={i} gap={12} style={{ padding: 12 }}><RoomKey number={a.roomNumber} /><View style={{ flex: 1 }}><Row wrap><T weight="semi">{a.guestName}</T>{a.vip ? <Tag tone="brand">VIP</Tag> : null}</Row>{a.note ? <T size={14} tone="text2">{a.note}</T> : null}</View></Row>)}</Rows></Section> : null}
        {tasks.length ? <Section title={`Still open at handover (${tasks.length})`}><Rows>{tasks.map((t) => <TaskRow key={t.id} task={t} showDepartment action={false} />)}</Rows></Section> : null}
        <Section title="Finishing your shift?"><Button block size="lg" icon={PenLine} label="Write a handover" disabled={!online} onPress={() => setWriting(true)} /></Section>
        {list.length > 1 ? <Section title="Earlier"><Rows>{list.filter((x) => x.id !== h.id).slice(0, 8).map((x) => <Button key={x.id} variant="quiet" block label={`${shiftName[x.shift]}, ${when(x.createdAt, tz)}`} onPress={() => setOpen(x.id)} style={{ justifyContent: 'flex-start', borderRadius: 0 }} />)}</Rows></Section> : null}
      </>}
      <Sheet open={writing} onClose={() => setWriting(false)} title="Write a handover">
        <T tone="text2">Open tasks, arrivals and room flags are added for you.</T>
        <Field label="Anything else the next shift should know? (optional)" multiline value={note} onChangeText={setNote} maxLength={2000} />
        <Button block size="lg" variant="primary" label="Create handover" busy={write.isPending} onPress={() => write.mutate(note.trim(), { onSuccess: (x) => { haptic.done(); setWriting(false); setNote(''); setOpen(x.id); toast('Handover created'); }, onError: (e) => { setWriting(false); toast.error(e); } })} />
      </Sheet>
    </Screen>
  );
}
