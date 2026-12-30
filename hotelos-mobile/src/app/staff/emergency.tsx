import { useLocalSearchParams, useRouter } from 'expo-router';
import { Phone, Siren, WifiOff } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Linking, Pressable, View } from 'react-native';
import { api } from '../../lib/api';
import { onlineStore, probe } from '../../lib/connection';
import { haptic } from '../../lib/haptics';
import { useApi, useSend } from '../../lib/query';
import { useProperty } from '../../lib/session';
import type { Room, Task } from '../../lib/types';
import { radius, useC } from '../../theme';
import { Button, Choices, Field, Notice, T } from '../../ui/base';
import { confirm } from '../../ui/feedback';
import { Screen } from '../../ui/screen';

const kinds = ['Medical', 'Fire or smoke', 'Threat or violence', 'Flood or gas', 'Someone missing'];
const HOLD = 1200;

export default function Emergency() {
  const p = useLocalSearchParams<{ roomId?: string }>(); const router = useRouter(); const property = useProperty(); const online = onlineStore.use();
  const rooms = useApi<Room[]>('/rooms').data; const [kind, setKind] = useState<string | null>(null); const [more, setMore] = useState(''); const [number, setNumber] = useState<string | null>(null);
  const typed = (number ?? rooms?.find((r) => r.id === p.roomId)?.number ?? '').trim(); const room = rooms?.find((r) => r.number.toLowerCase() === typed.toLowerCase());
  const send = useSend((body: { roomId?: string; details: string }) => api<Task>('/emergency', { body }), ['tasks', 'overview', 'rooms']);
  const place = typed && !room ? ` Location given: ${typed}.` : ''; const details = `${[kind, more.trim()].filter(Boolean).join(': ')}${place}`; const ready = !!kind || !!more.trim();
  const go = () => { if (send.isPending || !ready) return; send.mutate({ roomId: room?.id, details }, { onSuccess: () => haptic.done(), onError: () => haptic.bad() }); };
  const ask = async () => { if (await confirm({ title: 'Send this emergency?', body: `${details.replace(/\.?$/, '.')}${room ? ` Room ${room.number}.` : ''} Security and the front desk are alerted straight away.`, action: 'Send now', danger: true })) go(); };
  const call = property?.phone ? <Button block size="lg" icon={Phone} label={`Call ${property.phone}`} accessibilityLabel={`Call reception on ${property.phone}`} onPress={() => void Linking.openURL(`tel:${property.phone.replace(/[^\d+]/g, '')}`)} /> : null;

  if (send.data) return (
    <Screen back title="Emergency sent" footer={<Button block size="lg" variant="primary" label="Follow what happens" onPress={() => router.replace(`/staff/task/${send.data!.id}`)} />}>
      <Notice tone="ok" icon={Siren} title="Security and the front desk have been alerted">Stay with the person if it's safe. Add notes to the task as things change.</Notice>{call}
    </Screen>
  );
  return (
    <Screen back title="Report an emergency"
      footer={online ? <Hold ready={ready} busy={send.isPending} onHeld={go} onTap={() => void ask()} /> : <Button block size="lg" label="Check the connection again" onPress={() => void probe()} />}>
      {!online ? <Notice tone="bad" icon={WifiOff} title="You're offline, so this can't be sent">Call instead. Emergencies are never held back to send later.</Notice> : send.error ? <Notice tone="bad" icon={WifiOff} title="It was not sent">{`${send.error.message} Call reception if you can't get through.`}</Notice> : <T tone="text2">In immediate danger, call the emergency services first.</T>}
      {!online || send.error ? call : null}
      <Choices label="What's happening?" value={kind} options={kinds.map((k) => ({ value: k, label: k }))} onChange={setKind} />
      <Field label="Room or place" hint={room ? `Room ${room.number}, floor ${room.floor}` : 'A room number, or somewhere like "pool" or "car park"'} value={number ?? typed} onChangeText={setNumber} autoCorrect={false} maxLength={80} />
      <Field label="Anything that helps (optional)" multiline value={more} onChangeText={setMore} maxLength={1000} />
      {online && !send.error ? call : null}
    </Screen>
  );
}

/** Hold to send. A tap, a keyboard or a screen reader gets a confirmation instead, so nobody is locked out and nothing goes by accident. */
function Hold({ ready, busy, onHeld, onTap }: { ready: boolean; busy: boolean; onHeld: () => void; onTap: () => void }) {
  const c = useC(); const [fill] = useState(() => new Animated.Value(0)); const timer = useRef<ReturnType<typeof setTimeout>>(undefined); const held = useRef(false); const [down, setDown] = useState(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  const start = () => {
    held.current = false; setDown(true); haptic.press();
    Animated.timing(fill, { toValue: 1, duration: HOLD, easing: Easing.linear, useNativeDriver: false }).start();
    timer.current = setTimeout(() => { held.current = true; onHeld(); }, HOLD);
  };
  const end = () => { clearTimeout(timer.current); setDown(false); fill.stopAnimation(); Animated.timing(fill, { toValue: 0, duration: 160, useNativeDriver: false }).start(); };
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Send emergency" accessibilityHint="Asks you to confirm" accessibilityState={{ disabled: !ready, busy }} disabled={!ready || busy} onPressIn={start} onPressOut={end} onPress={() => { if (!held.current) onTap(); }} delayLongPress={HOLD * 10}
      style={{ minHeight: 76, borderRadius: radius.md, overflow: 'hidden', backgroundColor: ready ? c.bad : c.surface2, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: c.text, opacity: 0.35, width: fill.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }} />
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><Siren size={24} color={ready ? c.surface : c.text2} /><T size={18} weight="bold" colour={ready ? c.surface : c.text2}>{busy ? 'Sending' : !ready ? "Say what's happening first" : down ? 'Keep holding' : 'Hold to send'}</T></View>
    </Pressable>
  );
}
