import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import { api } from './api';
import { readJson, writeJson } from './storage';
import { createStore } from './store';

/**
 * Expo Go on Android no longer supports remote push and complains on import, so the module is
 * loaded only where it works. Everywhere else the app simply doesn't offer notifications.
 */
export const pushSupported = Platform.OS !== 'web' && Device.isDevice
  && !(Platform.OS === 'android' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient);
const load = () => import('expo-notifications');

const KEY = 'hotelos.push';
interface Saved { asked: boolean; token: string | null }
/** `asked` is true once the person has answered our own explanation, so it is never shown twice. */
export const pushStore = createStore<Saved>({ asked: false, token: null });
const save = (s: Saved) => { pushStore.set(s); void writeJson(KEY, s); };

export async function loadPush() {
  const saved = await readJson<Saved>(KEY); if (saved) pushStore.set(saved);
  if (!pushSupported) return;
  const N = await load();
  N.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true }) });
  if (Platform.OS === 'android') await N.setNotificationChannelAsync('default', { name: 'Tasks and messages', importance: N.AndroidImportance.HIGH });
}

export type PushOutcome = 'on' | 'blocked' | 'failed';
/** Call only after the person has said yes to the in-app explanation. */
export async function turnOnPush(): Promise<PushOutcome> {
  const N = await load();
  let perm = await N.getPermissionsAsync();
  if (!perm.granted && perm.canAskAgain) perm = await N.requestPermissionsAsync();
  if (!perm.granted) { save({ asked: true, token: null }); return 'blocked'; }
  try {
    const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
    const token = (await N.getExpoPushTokenAsync({ projectId })).data;
    await api('/me/push-token', { method: 'POST', body: { token, platform: Platform.OS } });
    save({ asked: true, token });
    return 'on';
  } catch { save({ asked: true, token: null }); return 'failed'; }
}
export const declinePush = () => save({ asked: true, token: null });
/** Tells the server to stop, before the session that authorises it goes away. */
export async function turnOffPush() {
  const { token } = pushStore.get();
  if (token) await api('/me/push-token', { method: 'DELETE', body: { token }, timeoutMs: 4000 }).catch(() => {});
  save({ asked: true, token: null });
}
/** After signing in again on a phone that already said yes, register the token for the new person. */
export async function refreshPush() {
  if (!pushSupported || !pushStore.get().token) return;
  const N = await load();
  if ((await N.getPermissionsAsync()).granted) await turnOnPush(); else save({ asked: true, token: null });
}

/** Calls back with the link of a tapped notification, including the one that opened the app. */
export function watchTaps(open: (link: string | null) => void) {
  if (!pushSupported) return () => {};
  let off = () => {}; let stopped = false;
  void load().then((N) => {
    if (stopped) return;
    const linkOf = (r: { notification: { request: { content: { data?: Record<string, unknown> | null } } } }) => { const l = r.notification.request.content.data?.link; return typeof l === 'string' ? l : null; };
    const first = N.getLastNotificationResponse();
    if (first) { N.clearLastNotificationResponse(); open(linkOf(first)); }
    const sub = N.addNotificationResponseReceivedListener((r) => { N.clearLastNotificationResponse(); open(linkOf(r)); });
    off = () => sub.remove();
  });
  return () => { stopped = true; off(); };
}
export async function setBadge(n: number) { if (pushSupported && pushStore.get().token) await (await load()).setBadgeCountAsync(n).catch(() => {}); }
