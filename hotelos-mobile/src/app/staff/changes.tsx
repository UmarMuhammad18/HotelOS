import { useRouter } from 'expo-router';
import { Hourglass, TriangleAlert } from 'lucide-react-native';
import { View } from 'react-native';
import { changesStore, queue } from '../../lib/changes';
import { ago } from '../../lib/format';
import { Button, Panel, Row, Section, T } from '../../ui/base';
import { Empty, toast } from '../../ui/feedback';
import { Screen } from '../../ui/screen';
import { useC } from '../../theme';

/** Every change made on this phone that the hotel doesn't have yet, and the ones that clash with someone else's. */
export default function Changes() {
  const all = changesStore.use(); const c = useC(); const router = useRouter();
  const clashes = all.filter((x) => x.conflict); const waiting = all.filter((x) => !x.conflict);
  return (
    <Screen back title="Unsent changes">
      {!all.length ? <Empty title="Everything is sent" action={<Button label="Back to work" onPress={() => router.replace('/staff')} />}>Changes you make without a connection wait here, then send themselves.</Empty> : null}
      {clashes.length ? <Section title="Needs a decision">{clashes.map((x) => (
        <Panel key={x.id}>
          <Row gap={10} style={{ alignItems: 'flex-start' }}><TriangleAlert size={21} color={c.warn} style={{ marginTop: 2 }} /><View style={{ flex: 1, gap: 3 }}><T weight="bold">{x.label}</T><T>{x.conflict!.kind === 'changed' ? `Someone changed this before yours arrived. ${x.conflict!.message}` : x.conflict!.message}</T><T size={14} tone="text2">{`Your change: ${x.action.toLowerCase()}, ${ago(new Date(x.createdAt).toISOString())}`}</T></View></Row>
          <View style={{ gap: 8 }}>
            <Button block size="lg" variant="primary" label={x.conflict!.kind === 'changed' ? 'Keep how it is now' : 'Drop my change'} onPress={() => { queue.discard(x.id); toast('Your change was dropped'); void queue.flush(); }} />
            <Button block size="lg" label={x.conflict!.kind === 'changed' ? 'Use my change' : 'Try again'} onPress={() => void queue.force(x.id)} />
          </View>
        </Panel>
      ))}</Section> : null}
      {waiting.length ? <Section title="Waiting to send">{waiting.map((x) => <Row key={x.id} gap={10} style={{ alignItems: 'flex-start' }}><Hourglass size={18} color={c.text2} style={{ marginTop: 3 }} /><View style={{ flex: 1 }}><T weight="semi">{x.label}</T><T size={14} tone="text2">{`${x.action}, ${ago(new Date(x.createdAt).toISOString())}`}</T></View><Button variant="quiet" label="Take back" accessibilityLabel={`Take back: ${x.action}, ${x.label}`} onPress={() => { if (!queue.cancel(x.id)) toast('That change is already on its way'); }} /></Row>)}<T size={14} tone="text2">They send in this order as soon as the hotel can be reached.</T></Section> : null}
    </Screen>
  );
}
