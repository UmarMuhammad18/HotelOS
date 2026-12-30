import { AlarmClock, Bath, BrushCleaning, Car, ConciergeBell, Hammer, Luggage, Moon, UtensilsCrossed, type LucideIcon } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { api } from '../lib/api';
import { onlineStore } from '../lib/connection';
import { ago, guestStatusLabel, requestLabel } from '../lib/format';
import { haptic } from '../lib/haptics';
import { useSend } from '../lib/query';
import type { RequestKind, Task } from '../lib/types';
import { font, useC } from '../theme';
import { Button, Choices, Field, Row, T, Tag, type TProps } from './base';
import { Sheet, toast } from './feedback';

/** Titles in the guest app use the hotel's display face. */
export const Serif = (p: TProps) => <T accessibilityRole="header" size={28} {...p} style={[{ fontFamily: font.display }, p.style]} />;

export const requestIcon: Record<RequestKind, LucideIcon> = { towels: Bath, cleaning: BrushCleaning, maintenance: Hammer, room_service: UtensilsCrossed, wake_up: AlarmClock, luggage: Luggage, taxi: Car, late_checkout: Moon, other: ConciergeBell };
export const requestKinds: RequestKind[] = ['towels', 'cleaning', 'room_service', 'maintenance', 'taxi', 'wake_up', 'luggage', 'late_checkout', 'other'];
const prompts: Record<RequestKind, { label: string; hint?: string; required?: boolean; time?: 'when' | 'needed' }> = {
  towels: { label: 'How many, or anything special? (optional)', time: 'when' }, cleaning: { label: 'Anything we should know? (optional)', time: 'when' },
  maintenance: { label: "What's not working?", required: true, time: 'when' }, room_service: { label: 'What would you like?', hint: "Tell us about any allergies too.", required: true, time: 'when' },
  wake_up: { label: 'Anything else? (optional)', time: 'needed' }, luggage: { label: 'How many bags? (optional)', time: 'when' },
  taxi: { label: 'Where are you going?', required: true, time: 'needed' }, late_checkout: { label: 'Anything we should know? (optional)', time: 'needed' }, other: { label: 'How can we help?', required: true },
};
const suggestions: Partial<Record<RequestKind, string[]>> = { wake_up: ['06:00', '06:30', '07:00', '07:30', '08:00'], taxi: ['As soon as possible'], late_checkout: ['12:00', '13:00', '14:00'] };
const usual = ['As soon as possible', 'This afternoon', 'This evening'];

/** One request, from a tap to sent. */
export function RequestSheet({ kind, onClose }: { kind: RequestKind | null; onClose: () => void }) {
  const [details, setDetails] = useState(''); const [time, setTime] = useState(''); const [error, setError] = useState<string | null>(null); const [shown, setShown] = useState<RequestKind>('other'); const online = onlineStore.use();
  useEffect(() => { if (kind) { setShown(kind); setDetails(''); setError(null); setTime(prompts[kind].time === 'when' ? usual[0] : ''); } }, [kind]);
  const send = useSend((body: { kind: RequestKind; details?: string; preferredTime?: string }) => api<Task>('/guest/requests', { body }), ['guest']);
  const p = prompts[shown]; const options = suggestions[shown] ?? usual;
  const submit = () => {
    if (p.required && !details.trim()) { setError('Add a few words so we send the right person.'); haptic.warn(); return; }
    if (p.time === 'needed' && !time.trim()) { setError('Choose or type a time.'); haptic.warn(); return; }
    setError(null);
    send.mutate({ kind: shown, details: details.trim() || undefined, preferredTime: time.trim() || undefined }, { onSuccess: () => { haptic.done(); onClose(); toast("Sent. We're on it."); }, onError: (e) => setError(e.message) });
  };
  return (
    <Sheet open={!!kind} onClose={onClose} title={requestLabel[shown]}>
      {p.time ? <Choices label="When?" value={options.includes(time) ? time : null} options={options.map((t) => ({ value: t, label: t }))} onChange={setTime} /> : null}
      {p.time === 'needed' ? <Field label="Or type a time" value={options.includes(time) ? '' : time} onChangeText={setTime} placeholder="09:45" maxLength={40} /> : null}
      <Field label={p.label} hint={p.hint} multiline value={details} onChangeText={setDetails} maxLength={1000} />
      {error ? <T weight="semi" tone="bad" accessibilityRole="alert" accessibilityLiveRegion="assertive">{error}</T> : null}
      <Button block size="lg" variant="primary" label={online ? 'Send request' : "You're offline"} disabled={!online} busy={send.isPending} onPress={submit} />
    </Sheet>
  );
}

const reached: Record<Task['status'], number> = { open: 1, assigned: 1, in_progress: 2, done: 3, cancelled: 0 };
/** Where a guest's request has got to, in words and three bars. */
export function RequestRow({ task }: { task: Task }) {
  const c = useC(); const n = reached[task.status];
  return (
    <View accessible accessibilityLabel={`${task.title}, ${guestStatusLabel[task.status]}, asked ${ago(task.createdAt)}`} style={{ padding: 14, gap: 10 }}>
      <Row between gap={12} style={{ alignItems: 'flex-start' }}><View style={{ flex: 1, gap: 2 }}><T weight="semi">{task.title}</T>{task.description && task.description !== task.title ? <T size={14} tone="text2" numberOfLines={3}>{task.description}</T> : null}</View><Tag tone={task.status === 'done' ? 'ok' : task.status === 'in_progress' ? 'info' : 'idle'}>{guestStatusLabel[task.status]}</Tag></Row>
      {n ? <Row gap={4}>{[1, 2, 3].map((i) => <View key={i} style={{ flex: 1, height: 5, borderRadius: 2, backgroundColor: i <= n ? (task.status === 'done' ? c.ok : c.brand) : c.surface3 }} />)}</Row> : null}
      <T size={14} tone="text2">{task.status === 'done' && task.completedAt ? `Finished ${ago(task.completedAt)}` : `Asked ${ago(task.createdAt)}`}</T>
    </View>
  );
}
