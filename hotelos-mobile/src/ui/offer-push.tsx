import { BellRing } from 'lucide-react-native';
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { declinePush, pushStore, pushSupported, turnOffPush, turnOnPush } from '../lib/push';
import { uniform } from '../theme';
import { Button, Panel, Row, T, Toggle } from './base';
import { toast } from './feedback';

async function ask(done: () => void) {
  const r = await turnOnPush(); done();
  if (r === 'on') toast('Notifications are on');
  else if (r === 'blocked') toast('Notifications are blocked for this app', { label: 'Settings', run: () => void Linking.openSettings() });
  else toast.error("Notifications couldn't be turned on. Try again from settings.");
}
/** Explains why before the phone's own one-time permission question appears. */
export function OfferPush({ why }: { why: string }) {
  const s = pushStore.use(); const [busy, setBusy] = useState(false);
  if (!pushSupported || s.asked) return null;
  return (
    <Panel>
      <Row gap={12} style={{ alignItems: 'flex-start' }}><BellRing size={22} color={uniform.brass} /><View style={{ flex: 1, gap: 4 }}><T weight="bold">Get told when it matters</T><T tone="text2" size={14}>{why}</T></View></Row>
      <Row gap={8} wrap><Button variant="primary" label="Turn on notifications" busy={busy} onPress={() => { setBusy(true); void ask(() => setBusy(false)); }} /><Button variant="quiet" label="Not now" onPress={declinePush} /></Row>
    </Panel>
  );
}
export function PushToggle({ hint }: { hint: string }) {
  const s = pushStore.use(); const [busy, setBusy] = useState(false);
  if (!pushSupported) return <View style={{ paddingVertical: 14 }}><T weight="semi">Notifications</T><T size={14} tone="text2">Available in the installed app on a phone.</T></View>;
  return <Toggle label="Notifications" hint={hint} value={!!s.token} busy={busy} onChange={(on) => { setBusy(true); if (on) void ask(() => setBusy(false)); else void turnOffPush().then(() => setBusy(false)); }} />;
}
