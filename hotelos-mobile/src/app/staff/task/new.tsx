import { useLocalSearchParams, useRouter } from 'expo-router';
import { Siren } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { api } from '../../../lib/api';
import { onlineStore } from '../../../lib/connection';
import { departmentLabel, departments } from '../../../lib/format';
import { haptic } from '../../../lib/haptics';
import { useApi, useSend } from '../../../lib/query';
import { useSession } from '../../../lib/session';
import type { Department, Priority, Room, Task } from '../../../lib/types';
import { Button, Choices, Field, Notice, Section } from '../../../ui/base';
import { toast } from '../../../ui/feedback';
import { Screen } from '../../../ui/screen';

/** Problems people report from a room most often, and who fixes them. */
const problems: { title: string; department: Department }[] = [
  { title: 'Heating or air conditioning not working', department: 'maintenance' }, { title: 'Leak or blocked drain', department: 'maintenance' },
  { title: 'Light or socket not working', department: 'maintenance' }, { title: 'TV or wifi not working', department: 'maintenance' },
  { title: 'Door or lock fault', department: 'maintenance' }, { title: 'Damaged furniture', department: 'maintenance' },
  { title: 'Missing linen or supplies', department: 'housekeeping' }, { title: 'Lost property found', department: 'front_desk' },
];
const dueIn = [{ value: '0', label: 'No deadline' }, { value: '30', label: '30 min' }, { value: '60', label: '1 hour' }, { value: '240', label: '4 hours' }, { value: '1440', label: 'Tomorrow' }];

export default function NewTask() {
  const p = useLocalSearchParams<{ roomId?: string; report?: string }>(); const router = useRouter(); const me = useSession()!.user; const online = onlineStore.use();
  const report = p.report === '1'; const rooms = useApi<Room[]>('/rooms').data;
  const [title, setTitle] = useState(''); const [description, setDescription] = useState('');
  const [department, setDepartment] = useState<Department | null>(report ? 'maintenance' : me.department);
  const [priority, setPriority] = useState<Priority>('normal'); const [minutes, setMinutes] = useState('0');
  const [number, setNumber] = useState<string | null>(null); const [tried, setTried] = useState(false); const [mine, setMine] = useState('no');
  const preset = rooms?.find((r) => r.id === p.roomId); const typed = (number ?? preset?.number ?? '').trim();
  const room = useMemo(() => rooms?.find((r) => r.number.toLowerCase() === typed.toLowerCase()), [rooms, typed]);
  const create = useSend((body: Record<string, unknown>) => api<Task>('/tasks', { body }), ['tasks', 'rooms', 'overview']);
  const roomError = typed && rooms && !room ? `There is no room ${typed} here.` : null;
  const submit = () => {
    setTried(true);
    if (!title.trim() || !department || roomError) { haptic.warn(); return; }
    create.mutate({ title: title.trim(), description: description.trim() || undefined, department, priority, roomId: room?.id, assigneeId: mine === 'yes' ? me.id : undefined, dueAt: minutes === '0' ? undefined : new Date(Date.now() + Number(minutes) * 60_000).toISOString() }, {
      onSuccess: (t) => { haptic.done(); router.back(); toast(report ? 'Problem reported' : 'Task created', { label: 'Open', run: () => router.push(`/staff/task/${t.id}`) }); }, onError: (e) => toast.error(e),
    });
  };
  return (
    <Screen back title={report ? `Report a problem${preset ? ` in ${preset.number}` : ''}` : 'New task'} offlineNote="New tasks need a connection."
      footer={<Button block size="lg" variant="primary" label={report ? 'Send report' : 'Create task'} busy={create.isPending} disabled={!online} onPress={submit} />}>
      {report ? <Choices label="Common problems" value={title} options={problems.map((x) => ({ value: x.title, label: x.title }))} onChange={(t) => { setTitle(t); setDepartment(problems.find((x) => x.title === t)?.department ?? department); }} /> : null}
      <Section>
        <Field label={report ? "What's wrong?" : 'What needs doing?'} value={title} onChangeText={setTitle} maxLength={140} error={tried && !title.trim() ? 'Say what needs doing in a few words.' : null} />
        <Field label="Room number" hint="Leave empty for corridors, lobby and other shared areas." value={number ?? preset?.number ?? ''} onChangeText={setNumber} autoCapitalize="characters" autoCorrect={false} error={roomError} />
        <Field label="Details (optional)" value={description} onChangeText={setDescription} multiline maxLength={2000} />
      </Section>
      <Choices label="Who should handle it?" value={department} options={departments.map((d) => ({ value: d, label: departmentLabel[d] }))} onChange={setDepartment} />
      {tried && !department ? <Notice tone="bad" icon={Siren} title="Choose a department" /> : null}
      <Choices label="Priority" value={priority} options={[{ value: 'low', label: 'Low' }, { value: 'normal', label: 'Normal' }, { value: 'high', label: 'High' }]} onChange={setPriority} />
      <Choices label="Needed within" value={minutes} options={dueIn} onChange={setMinutes} />
      {!report ? <Choices label="Do it yourself?" value={mine} options={[{ value: 'no', label: 'Leave it for anyone' }, { value: 'yes', label: 'Assign it to me' }]} onChange={setMine} /> : null}
      <View><Button variant="quiet" icon={Siren} label="Someone in danger? Report an emergency" onPress={() => router.replace(`/staff/emergency${room ? `?roomId=${room.id}` : ''}`)} style={{ paddingHorizontal: 0 }} /></View>
    </Screen>
  );
}
