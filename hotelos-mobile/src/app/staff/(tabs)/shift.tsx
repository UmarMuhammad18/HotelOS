import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronRight, ClipboardList, Plus } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useWithChanges } from '../../../lib/changes';
import { departmentLabel, departments, greeting, plural } from '../../../lib/format';
import { haptic } from '../../../lib/haptics';
import { useApi } from '../../../lib/query';
import { useProperty, useSession } from '../../../lib/session';
import type { Department, Handover, Task } from '../../../lib/types';
import { radius, useC } from '../../../theme';
import { Button, Panel, Row, Rows, Section, Segmented, T } from '../../../ui/base';
import { Empty, ErrorState, Skeleton } from '../../../ui/feedback';
import { OfferPush } from '../../../ui/offer-push';
import { Screen } from '../../../ui/screen';
import { ConflictNotice, StaffActions, usePropertySwitch } from '../../../ui/staff';
import { byUrgency, CurrentTask, isActive, isLate, TaskRow } from '../../../ui/tasks';

type View3 = 'mine' | 'everyone' | 'done';

export default function Shift() {
  const router = useRouter(); const me = useSession()!.user; const property = useProperty();
  const params = useLocalSearchParams<{ view?: View3 }>();
  const [view, setView] = useState<View3>('mine');
  useEffect(() => { if (params.view) setView(params.view); }, [params.view]);
  const active = useApi<Task[]>('/tasks'); const done = useApi<Task[]>('/tasks', { status: 'done' }, view === 'done');
  const { sheet, ...switcher } = usePropertySwitch();
  const q = view === 'done' ? done : active;
  const manages = me.role !== 'staff';
  return (
    <Screen title={manages ? 'Tasks' : `${greeting(property?.timezone)}, ${me.name.split(' ')[0]}`} {...switcher} actions={<StaffActions />} updatedAt={q.dataUpdatedAt || undefined} refresh={q.refetch}
      footer={<Button block size="lg" variant="primary" icon={Plus} label="New task" onPress={() => router.push('/staff/task/new')} />}>
      <View style={{ gap: 16 }}>
        <Segmented label="Which tasks" value={view} onChange={setView} options={[{ value: 'mine', label: manages ? 'Mine' : 'My shift' }, { value: 'everyone', label: 'Everyone' }, { value: 'done', label: 'Finished' }]} />
        <ConflictNotice />
      </View>
      {!q.data ? q.error ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : <Skeleton height={82} count={5} />
        : view === 'mine' ? <Mine tasks={q.data} /> : view === 'everyone' ? <Everyone tasks={q.data} /> : <Finished tasks={q.data} />}
      {sheet}
    </Screen>
  );
}

function Mine({ tasks }: { tasks: Task[] }) {
  const me = useSession()!.user;
  const all = (useWithChanges('task', tasks) ?? []).filter(isActive).sort(byUrgency);
  const mine = all.filter((t) => t.assignee?.id === me.id);
  const now = mine.filter((t) => t.status === 'in_progress'); const next = mine.filter((t) => t.status !== 'in_progress');
  const waiting = all.filter((t) => !t.assignee && (!me.department || t.department === me.department || t.priority === 'emergency'));
  const place = me.department ? departmentLabel[me.department] : 'any department';
  return (
    <>
      {now.length ? <Section title={now.length > 1 ? `Doing now (${now.length})` : 'Doing now'}>{now.map((t) => <CurrentTask key={t.id} task={t} />)}</Section> : null}
      <HandoverPrompt />
      <OfferPush why="New tasks for you, emergencies and guest replies arrive even when your phone is in your pocket. You can turn this off at any time." />
      {next.length ? <Section title={now.length ? 'Yours next' : 'Yours'} side={<Late tasks={next} />}><Rows>{next.map((t) => <TaskRow key={t.id} task={t} />)}</Rows></Section> : null}
      <Section title={waiting.length ? me.department ? `Waiting in ${place.toLowerCase()}` : 'Not given to anyone yet' : undefined} side={<Late tasks={waiting} />}>
        {waiting.length ? <Rows>{waiting.map((t) => <TaskRow key={t.id} task={t} showDepartment={!me.department} />)}</Rows>
          : !mine.length ? <Empty title="All clear">{`You have no tasks and nothing is waiting in ${place.toLowerCase()}. New work appears here by itself.`}</Empty>
            : <T tone="text2">{`Nothing else is waiting in ${place.toLowerCase()}.`}</T>}
      </Section>
    </>
  );
}
function Late({ tasks }: { tasks: Task[] }) { const n = tasks.filter(isLate).length; return n ? <T size={14} weight="bold" tone="bad">{`${n} late`}</T> : null; }

/** The last shift's handover, until this person has said they read it. */
function HandoverPrompt() {
  const router = useRouter(); const c = useC(); const me = useSession()!.user;
  const latest = useApi<Handover[]>('/handover').data?.[0];
  if (!latest || latest.createdBy === me.name || latest.acknowledgedBy.some((a) => a.name === me.name) || Date.now() - Date.parse(latest.createdAt) > 16 * 3600_000) return null;
  return (
    <Pressable accessibilityRole="button" onPress={() => { haptic.tap(); router.push('/staff/handover'); }}>
      <Panel style={{ flexDirection: 'row', alignItems: 'center' }}><ClipboardList size={24} color={c.brand} /><View style={{ flex: 1 }}><T weight="semi">{`Read the ${latest.shift} handover`}</T><T size={14} tone="text2">{[plural(latest.openTasks.length, 'open task'), plural(latest.arrivals.length, 'arrival'), latest.flags.length ? plural(latest.flags.length, 'flag') : null].filter(Boolean).join(', ')}</T></View><ChevronRight size={20} color={c.text2} /></Panel>
    </Pressable>
  );
}

function Everyone({ tasks }: { tasks: Task[] }) {
  const c = useC(); const [dept, setDept] = useState<Department | null>(null);
  const all = (useWithChanges('task', tasks) ?? []).filter(isActive).sort(byUrgency);
  const list = dept ? all.filter((t) => t.department === dept) : all;
  const late = list.filter(isLate); const rest = list.filter((t) => !isLate(t));
  const chip = (key: Department | null, label: string, n: number) => {
    const on = dept === key;
    return <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: on }} aria-pressed={on} onPress={() => { haptic.tap(); setDept(key); }} style={{ minHeight: 44, paddingHorizontal: 13, borderRadius: radius.md, borderWidth: 1, borderColor: on ? c.brand : c.line, backgroundColor: on ? c.brandSoft : c.surface, flexDirection: 'row', gap: 7, alignItems: 'center' }}><T size={14} weight="semi" colour={on ? c.onBrandSoft : c.text}>{label}</T><T size={14} tabular colour={on ? c.onBrandSoft : c.text2}>{n}</T></Pressable>;
  };
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16, marginVertical: -8, flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
        {chip(null, 'All', all.length)}{departments.map((d) => ({ d, n: all.filter((t) => t.department === d).length })).filter((x) => x.n || x.d === dept).map((x) => chip(x.d, departmentLabel[x.d], x.n))}
      </ScrollView>
      {!list.length ? <Empty title="No active tasks">Everything has been finished.</Empty> : null}
      {late.length ? <Section title={`Late (${late.length})`}><Rows>{late.map((t) => <TaskRow key={t.id} task={t} showDepartment={!dept} showStatus />)}</Rows></Section> : null}
      {rest.length ? <Section title={late.length ? 'On time' : undefined}><Rows>{rest.map((t) => <TaskRow key={t.id} task={t} showDepartment={!dept} showStatus />)}</Rows></Section> : null}
    </>
  );
}

function Finished({ tasks }: { tasks: Task[] }) {
  const me = useSession()!.user; const [more, setMore] = useState(40);
  const all = [...tasks].filter((t) => t.status === 'done').sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
  const mine = all.filter((t) => t.assignee?.id === me.id).slice(0, 20); const others = all.filter((t) => t.assignee?.id !== me.id);
  if (!all.length) return <Empty title="Nothing finished yet">Finished tasks are kept here, and can be reopened.</Empty>;
  return (
    <>
      {mine.length ? <Section title="Finished by you"><Rows>{mine.map((t) => <TaskRow key={t.id} task={t} action={false} />)}</Rows></Section> : null}
      {others.length ? <Section title={mine.length ? 'Finished by others' : undefined}><Rows>{others.slice(0, more).map((t) => <TaskRow key={t.id} task={t} action={false} showDepartment />)}</Rows></Section> : null}
      {others.length > more ? <Row style={{ justifyContent: 'center' }}><Button label="Show more" onPress={() => setMore(more + 40)} /></Row> : null}
    </>
  );
}
