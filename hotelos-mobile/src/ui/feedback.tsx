import { TriangleAlert, X } from 'lucide-react-native';
import { useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, KeyboardAvoidingView, Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from '../lib/api';
import { haptic } from '../lib/haptics';
import { createStore } from '../lib/store';
import { radius, useC, useTheme } from '../theme';
import { Button, H2, IconButton, Row, T } from './base';

export const messageOf = (e: unknown) => e instanceof Error ? e.message : 'Something went wrong. Try again.';

export function Skeleton({ height = 76, count = 1 }: { height?: number; count?: number }) {
  const c = useC();
  return <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ gap: 10 }}>{Array.from({ length: count }, (_, i) => <View key={i} style={{ height, borderRadius: radius.lg, backgroundColor: c.surface2, opacity: 1 - i * 0.18 }} />)}</View>;
}
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <View style={{ paddingVertical: 36, paddingHorizontal: 20, alignItems: 'center', gap: 8 }}><H2 centre>{title}</H2>{children ? <T tone="text2" centre style={{ maxWidth: 340 }}>{children}</T> : null}{action ? <View style={{ marginTop: 8 }}>{action}</View> : null}</View>;
}
export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const denied = error instanceof ApiError && error.status === 403; const gone = error instanceof ApiError && error.status === 404;
  return <Empty title={denied ? "You don't have access to this" : gone ? 'This is no longer here' : "This didn't load"} action={retry && !denied && !gone ? <Button label="Try again" onPress={retry} /> : undefined}>{messageOf(error)}</Empty>;
}

/* Toasts */
interface ToastItem { id: number; text: string; bad?: boolean; action?: { label: string; run: () => void } }
const toasts = createStore<ToastItem | null>(null);
/** How far a message must float above the bottom edge so it never covers the buttons people need next. Set by the focused screen. */
export const toastLift = createStore(24);
let seq = 0;
const show = (t: Omit<ToastItem, 'id'>) => {
  const id = ++seq; toasts.set({ ...t, id });
  AccessibilityInfo.announceForAccessibility?.(t.action ? `${t.text}. ${t.action.label} available.` : t.text);
  setTimeout(() => { if (toasts.get()?.id === id) toasts.set(null); }, t.action || t.bad ? 8000 : 4000);
};
/** toast('Task finished', { label: 'Undo', run }) or toast.error(e). One at a time: the latest is the one that matters. */
export const toast = Object.assign((text: string, action?: ToastItem['action']) => show({ text, action }), {
  error: (e: unknown) => { haptic.bad(); show({ text: messageOf(e), bad: true }); },
});
export function Toaster() {
  const t = toasts.use(); const { c } = useTheme(); const lift = toastLift.use();
  if (!t) return null;
  const ink = t.bad ? '#ffffff' : c.onToast;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 12, right: 12, bottom: lift + 12, alignItems: 'center' }}>
      <View accessibilityLiveRegion="polite" role="status" style={{ width: '100%', maxWidth: 480, minHeight: 56, backgroundColor: t.bad ? c.toastBad : c.toast, borderRadius: radius.md, paddingLeft: 16, paddingRight: 6, flexDirection: 'row', alignItems: 'center', gap: 8, boxShadow: '0 8px 28px rgba(0,0,0,0.3)' }}>
        <T weight="medium" colour={ink} style={{ flex: 1, paddingVertical: 12 }}>{t.text}</T>
        {t.action ? <Pressable accessibilityRole="button" accessibilityLabel={t.action.label} onPress={() => { haptic.press(); toasts.set(null); t.action!.run(); }} style={{ minHeight: 48, minWidth: 64, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' }}><T weight="bold" colour={ink} style={{ textDecorationLine: 'underline' }}>{t.action.label}</T></Pressable>
          : t.bad ? <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={() => toasts.set(null)} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}><X size={20} color={ink} /></Pressable> : null}
      </View>
    </View>
  );
}

/** A panel that rises from the bottom, within thumb reach. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const c = useC(); const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={{ position: 'absolute', top: -400, left: 0, right: 0, bottom: 0, backgroundColor: c.scrim }} />
        <View accessibilityViewIsModal style={{ backgroundColor: c.surface, borderTopLeftRadius: 18, borderTopRightRadius: 18, maxHeight: '88%', width: '100%', maxWidth: 640, alignSelf: 'center' }}>
          <Row between style={{ paddingLeft: 20, paddingRight: 10, paddingTop: 12, paddingBottom: 4 }}><H2 size={22} style={{ flex: 1 }}>{title}</H2><IconButton icon={X} label="Close" onPress={onClose} /></Row>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingTop: 8, paddingBottom: insets.bottom + 20, gap: 16 }}>{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

interface Ask { title: string; body: string; action: string; danger?: boolean; cancel?: string; done: (yes: boolean) => void }
const asks = createStore<Ask | null>(null);
/** Asks before something that is hard to take back. Resolves true only when the person confirms. */
export const confirm = (a: Omit<Ask, 'done'>) => new Promise<boolean>((resolve) => { haptic.warn(); asks.set({ ...a, done: resolve }); });
export function Confirmer() {
  const live = asks.use();
  // Keep the words while the sheet slides away.
  const [shown, setShown] = useState<Ask | null>(null);
  useEffect(() => { if (live) setShown(live); }, [live]);
  const end = (yes: boolean) => { const a = asks.get(); asks.set(null); a?.done(yes); };
  const a = live ?? shown;
  return (
    <Sheet open={!!live} onClose={() => end(false)} title={a?.title ?? ''}>
      <T tone="text2">{a?.body}</T>
      <View style={{ gap: 10 }}>
        <Button block size="lg" variant={a?.danger ? 'danger' : 'primary'} icon={a?.danger ? TriangleAlert : undefined} label={a?.action ?? ''} onPress={() => end(true)} />
        <Button block size="lg" label={a?.cancel ?? 'Cancel'} onPress={() => end(false)} />
      </View>
    </Sheet>
  );
}
