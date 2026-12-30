import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

const run = (f: () => Promise<void>) => { if (Platform.OS !== 'web') void f().catch(() => {}); };
export const haptic = {
  tap: () => run(() => Haptics.selectionAsync()),
  press: () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  done: () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  warn: () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
  bad: () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
};
