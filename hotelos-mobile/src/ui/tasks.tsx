import { useRouter } from 'expo-router';
import { AlarmClock, Building2, Check, Play, Siren, User } from 'lucide-react-native';
import { Pressable, View } from 'react-native';
import { changeTask } from '../lib/changes';
import { ago, departmentLabel, due, dueLine, statusLabel } from '../lib/format';
import { haptic } from '../lib/haptics';
import { useSession } from '../lib/session';
import type { Task } from '../lib/types';
import { font, keyShape, radius, uniform, useC } from '../theme';
import { Button, Row, T, Tag } from './base';
import { toast } from './feedback';
import { RoomKey } from './rack';

export const isActive = (t: Task) => t.status !== 'done' && t.status !== 'cancelled';
/** Late is worked out here as well as on the server, so it stays true while offline. */
export const isLate = (t: Task) => isActive(t) && (t.overdue || (!!t.dueAt && Date.parse(t.dueAt) < Date.now()));
/** Emergencies, then late, then high priority, then whatever is due soonest. */
export function byUrgency(a: Task, b: Task) {
  const score = (t: Task) => (t.priority === 'emergency' ? 0 : isLate(t) ? 1 : t.priority === 'high' ? 2 : t.priority === 'normal' ? 3 : 4);
  return score(a) - score(b) || (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9') || a.createdAt.localeCompare(b.createdAt);
}
export function startTask(t: Task) { haptic.press(); const undo = changeTask(t, 'in_progress', 'Start'); toast(`Started: ${t.title}`, { label: 'Undo', run: undo }); }
export function finishTask(t: Task) { haptic.done(); const undo = changeTask(t, 'done', 'Finish'); toast(`Finished: ${t.title}`, { label: 'Undo', run: undo }); }

export const TaskTime = ({ task }: { task: Task }) => {
  if (task.status === 'done') return <T size={14} tone="ok" weight="semi">{task.completedAt ? `Done ${ago(task.completedAt)}` : 'Done'}</T>;
  if (task.status === 'cancelled') return <T size={14} tone="text2">Cancelled</T>;
  if (isLate(task) && task.dueAt) return <Row gap={5}><AlarmClock size={15} color={useC().bad} /><T size={14} weight="bold" tone="bad">{dueLine(task.dueAt)}</T></Row>;
  return <T size={14} tone="text2">{task.dueAt ? dueLine(task.dueAt) : `Raised ${ago(task.createdAt)}`}</T>;
};

export function RoomMark({ task }: { task: Task }) {
  const c = useC();
  if (task.roomNumber) return <RoomKey number={task.roomNumber} />;
  return <View importantForAccessibility="no" style={{ minWidth: 50, minHeight: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface2, ...keyShape }}><Building2 size={20} color={c.text2} /></View>;
}

/** One task in a list: open it by tapping the words, move it on with the button. */
export function TaskRow({ task, action = true, showDepartment, showStatus }: { task: Task; action?: boolean; showDepartment?: boolean; showStatus?: boolean }) {
  const router = useRouter(); const c = useC(); const me = useSession()?.user;
  const mine = task.assignee?.id === me?.id; const going = task.status === 'in_progress';
  const canMove = action && isActive(task) && (mine || !task.assignee);
  const who = task.assignee && !mine ? task.assignee.name : null;
  const words = [task.roomNumber ? `Room ${task.roomNumber}` : 'No room', task.title, task.priority === 'emergency' ? 'emergency' : task.priority === 'high' ? 'high priority' : null, task.dueAt && isActive(task) ? due(task.dueAt) : null, statusLabel[task.status], who ? `with ${who}` : null].filter(Boolean).join(', ');
  return (
    <Row gap={10} style={{ padding: 12, backgroundColor: task.priority === 'emergency' && isActive(task) ? c.badSoft : undefined }}>
      <Pressable accessibilityRole="button" accessibilityLabel={words} accessibilityHint="Opens the task" onPress={() => { haptic.tap(); router.push(`/staff/task/${task.id}`); }} style={({ pressed }) => ({ flex: 1, flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 56, opacity: pressed ? 0.6 : 1 })}>
        <RoomMark task={task} />
        <View style={{ flex: 1, gap: 2 }}>
          <T weight="semi" numberOfLines={3}>{task.title}</T>
          <Row gap={10} wrap style={{ rowGap: 2 }}>
            {task.priority === 'emergency' ? <Row gap={4}><Siren size={15} color={c.bad} /><T size={14} weight="bold" tone="bad">Emergency</T></Row> : task.priority === 'high' ? <T size={14} weight="bold" tone="warn">High</T> : null}
            <TaskTime task={task} />
            {showStatus && isActive(task) ? <T size={14} tone="text2">{statusLabel[task.status]}</T> : null}
            {showDepartment ? <T size={14} tone="text2">{departmentLabel[task.department]}</T> : null}
            {who ? <Row gap={4} style={{ flexShrink: 1 }}><User size={14} color={c.text2} /><T size={14} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>{who}</T></Row> : null}
          </Row>
        </View>
      </Pressable>
      {canMove ? <Button size="lg" variant={going ? 'primary' : 'secondary'} icon={going ? Check : Play} label={going ? 'Finish' : 'Start'} accessibilityLabel={`${going ? 'Finish' : 'Start'}: ${task.title}`} onPress={() => going ? finishTask(task) : startTask(task)} style={{ paddingHorizontal: 14, alignSelf: 'center' }} /> : null}
    </Row>
  );
}

/** What someone is doing right now, in uniform colours, with the one button they need. */
export function CurrentTask({ task }: { task: Task }) {
  const router = useRouter(); const late = isLate(task);
  return (
    <View style={{ backgroundColor: uniform.claret, borderRadius: radius.lg, padding: 16, gap: 16 }}>
      <Pressable accessibilityRole="button" accessibilityHint="Opens the task" onPress={() => { haptic.tap(); router.push(`/staff/task/${task.id}`); }} style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
        <View style={{ minWidth: 64, minHeight: 58, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: uniform.blush, ...keyShape, borderBottomLeftRadius: 13, borderBottomRightRadius: 13 }}>
          {task.roomNumber ? <T size={22} weight="bold" tabular colour={uniform.claret} maxFontSizeMultiplier={1.4}>{task.roomNumber}</T> : <Building2 size={26} color={uniform.claret} />}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T size={18} weight="bold" colour={uniform.white}>{task.title}</T>
          <T size={14} weight={late ? 'bold' : 'medium'} colour={late ? uniform.window : uniform.blush}>{[task.startedAt ? `Started ${ago(task.startedAt)}` : 'Started just now', task.dueAt ? due(task.dueAt) : null].filter(Boolean).join(', ')}</T>
        </View>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`Finish: ${task.title}`} onPress={() => finishTask(task)} style={({ pressed }) => ({ minHeight: 64, borderRadius: radius.md, backgroundColor: pressed ? uniform.blush : uniform.white, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center' })}>
        <Check size={24} color={uniform.claret} strokeWidth={2.6} /><T size={18} weight="bold" colour={uniform.claret} style={{ fontFamily: font.bold }}>Finish</T>
      </Pressable>
    </View>
  );
}
export const PriorityTag = ({ task }: { task: Task }) => task.priority === 'emergency' ? <Tag tone="bad" icon={Siren}>Emergency</Tag> : task.priority === 'high' ? <Tag tone="warn">High priority</Tag> : task.priority === 'low' ? <Tag>Low priority</Tag> : null;
