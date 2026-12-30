import type { LucideIcon } from 'lucide-react-native';
import { View, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { font, useC } from '../theme';

export const TAB_BAR = 62;
/** Shared look for both tab bars. The current tab hangs a key foot under the bar's top edge. */
export function useTabOptions() {
  const c = useC(); const insets = useSafeAreaInsets();
  return {
    headerShown: false, sceneStyle: { backgroundColor: c.bg }, tabBarActiveTintColor: c.brand, tabBarInactiveTintColor: c.text2, tabBarHideOnKeyboard: true,
    tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.line, borderTopWidth: 1, height: TAB_BAR + insets.bottom, paddingTop: 2, paddingBottom: insets.bottom + 5 },
    tabBarLabelStyle: { fontFamily: font.semi, fontSize: 12 }, tabBarAllowFontScaling: false, tabBarLabelPosition: 'below-icon' as const,
    tabBarBadgeStyle: { backgroundColor: c.bad, color: c.surface, fontFamily: font.bold, fontSize: 12 },
  };
}
export const tabIcon = (Icon: LucideIcon) => function TabIcon({ color, focused }: { color: ColorValue; focused: boolean }) {
  const c = useC();
  return <View style={{ alignItems: 'center', justifyContent: 'center', width: 56, height: 28 }}>{focused ? <View style={{ position: 'absolute', top: -7, width: 36, height: 5, backgroundColor: c.brand, borderBottomLeftRadius: 5, borderBottomRightRadius: 5 }} /> : null}<Icon size={23} color={color as string} strokeWidth={focused ? 2.4 : 2} /></View>;
};
