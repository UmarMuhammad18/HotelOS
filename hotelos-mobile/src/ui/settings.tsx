import { View } from 'react-native';
import { signOut } from '../lib/auth';
import { queue } from '../lib/changes';
import { plural } from '../lib/format';
import { appearanceStore, setAppearance } from '../theme';
import { Panel, Segmented, T } from './base';
import { confirm } from './feedback';

export function AppSettings() {
  const a = appearanceStore.use();
  return <Panel><View style={{ gap: 10 }}><T weight="semi">Appearance</T><Segmented label="Appearance" value={a} onChange={setAppearance} options={[{ value: 'system', label: 'Automatic' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} /></View></Panel>;
}
/** Signs out, warning first if anything made on this phone has not reached the hotel yet. */
export async function leave() {
  const n = queue.list().length;
  const yes = await confirm(n
    ? { title: `${plural(n, 'change')} not sent yet`, body: 'They stay on this phone and are sent the next time you sign in here. Nobody else can see them until then.', action: 'Sign out anyway', danger: true, cancel: 'Stay signed in' }
    : { title: 'Sign out?', body: "Saved hotel data is removed from this phone, and you'll stop getting notifications.", action: 'Sign out', cancel: 'Stay signed in' });
  if (yes) await signOut();
}
