import { useIsFocused, useRouter } from 'expo-router';
import { ChevronDown, ChevronLeft, CloudOff, RefreshCw } from 'lucide-react-native';
import { useEffect, useState, type ReactNode, type Ref } from 'react';
import { KeyboardAvoidingView, Pressable, RefreshControl, ScrollView, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { onlineStore } from '../lib/connection';
import { changesStore } from '../lib/changes';
import { plural, when } from '../lib/format';
import { useC } from '../theme';
import { H1, IconButton, Row, T } from './base';
import { toastLift } from './feedback';
import { TAB_BAR } from './tabs';

/** Says plainly that what's on screen is saved, and from when. */
export function OfflineBanner({ updatedAt, note }: { updatedAt?: number; note?: string }) {
  const c = useC(); const online = onlineStore.use(); const waiting = changesStore.use().filter((x) => !x.conflict).length;
  if (online && !(waiting && changesStore.get().some((x) => x.waited))) return null;
  const queued = waiting ? ` ${plural(waiting, 'change')} waiting to send.` : '';
  return (
    <View accessibilityRole="alert" style={{ backgroundColor: online ? c.infoSoft : c.warnSoft, paddingHorizontal: 16, paddingVertical: 10 }}>
      <Row gap={10} style={{ maxWidth: 720, width: '100%', alignSelf: 'center' }}>{online ? <RefreshCw size={18} color={c.info} /> : <CloudOff size={18} color={c.warn} />}
        <T size={14} weight="semi" colour={online ? c.info : c.warn} style={{ flex: 1 }}>{online ? `Back online. Sending ${plural(waiting, 'change')}.` : `${updatedAt ? `Offline, showing ${when(updatedAt)}.` : 'Offline.'}${queued}${note ? ` ${note}` : ''}`}</T></Row>
    </View>
  );
}

interface ScreenProps {
  title?: string; titleNode?: ReactNode; sub?: ReactNode; onSub?: () => void; subLabel?: string; back?: boolean; actions?: ReactNode; children: ReactNode; footer?: ReactNode;
  updatedAt?: number; refresh?: () => Promise<unknown>; offlineNote?: string; scrollRef?: Ref<ScrollViewInstance>; onContentSizeChange?: () => void; fixed?: boolean;
}
/** Every screen: safe areas, title, offline banner, pull to refresh, and a footer in thumb reach that rises with the keyboard. */
export function Screen({ title, titleNode, sub, onSub, subLabel, back, actions, children, footer, updatedAt, refresh, offlineNote, scrollRef, onContentSizeChange, fixed }: ScreenProps) {
  const c = useC(); const insets = useSafeAreaInsets(); const router = useRouter(); const [pulling, setPulling] = useState(false);
  const focused = useIsFocused(); const [footerHeight, setFooterHeight] = useState(0);
  const lift = (footer ? footerHeight : back ? insets.bottom : 0) + (back ? 0 : TAB_BAR + insets.bottom);
  useEffect(() => { if (focused) toastLift.set(lift); }, [focused, lift]);
  const goBack = () => { if (router.canGoBack()) router.back(); else router.replace('/'); };
  const subText = typeof sub === 'string' ? <T size={14} tone="text2" weight="medium">{sub}</T> : sub;
  const inner = { width: '100%', maxWidth: 720, alignSelf: 'center' } as const;
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ paddingTop: insets.top + (back && !titleNode ? 4 : 10), paddingBottom: 8, paddingHorizontal: back ? 6 : 16, ...inner }}>
        <Row gap={back ? 2 : 8}>
          {back ? <IconButton icon={ChevronLeft} label="Back" onPress={goBack} /> : null}
          <View style={{ flex: 1 }}>
            {titleNode ?? <H1 size={back ? 22 : 28} numberOfLines={2}>{title}</H1>}
            {sub ? onSub ? <Pressable accessibilityRole="button" accessibilityLabel={subLabel} onPress={onSub} hitSlop={{ top: 10, bottom: 10, right: 20 }} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}>{subText}<ChevronDown size={16} color={c.text2} /></Pressable> : subText : null}
          </View>
          {actions ? <Row gap={0} style={{ marginRight: back ? 4 : -8, alignSelf: 'flex-start' }}>{actions}</Row> : null}
        </Row>
      </View>
      <OfflineBanner updatedAt={updatedAt} note={offlineNote} />
      {fixed ? <View style={{ flex: 1, ...inner }}>{children}</View> : (
        <ScrollView ref={scrollRef} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" onContentSizeChange={onContentSizeChange}
          contentContainerStyle={{ padding: 16, paddingTop: 8, paddingBottom: 32 + (back && !footer ? insets.bottom : 0), gap: 24, ...inner }}
          refreshControl={refresh ? <RefreshControl refreshing={pulling} tintColor={c.brand} colors={[c.brand]} onRefresh={() => { setPulling(true); void refresh().finally(() => setPulling(false)); }} /> : undefined}>
          {children}
        </ScrollView>
      )}
      {footer ? <View onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)} style={{ borderTopWidth: 1, borderTopColor: c.line, backgroundColor: c.surface, paddingBottom: back ? insets.bottom : 0 }}><View style={{ padding: 12, paddingHorizontal: 16, gap: 10, ...inner }}>{footer}</View></View> : null}
    </KeyboardAvoidingView>
  );
}
