import { HankenGrotesk_400Regular } from '@expo-google-fonts/hanken-grotesk/400Regular';
import { HankenGrotesk_500Medium } from '@expo-google-fonts/hanken-grotesk/500Medium';
import { HankenGrotesk_600SemiBold } from '@expo-google-fonts/hanken-grotesk/600SemiBold';
import { HankenGrotesk_700Bold } from '@expo-google-fonts/hanken-grotesk/700Bold';
import { YoungSerif_400Regular } from '@expo-google-fonts/young-serif/400Regular';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { refreshMe } from '../lib/auth';
import { conflictHandler, queue } from '../lib/changes';
import { onlineStore, watchConnection } from '../lib/connection';
import { haptic } from '../lib/haptics';
import { toScreen } from '../lib/links';
import { useLive } from '../lib/live';
import { loadPush, refreshPush, watchTaps } from '../lib/push';
import { forgetSavedData, persistOptions, queryClient, watchFocus } from '../lib/query';
import { loadServer } from '../lib/server';
import { loadSession, sessionStore, useSession } from '../lib/session';
import type { LiveEvent } from '../lib/types';
import { loadAppearance, useTheme } from '../theme';
import { Confirmer, toast, Toaster } from '../ui/feedback';

void SplashScreen.preventAutoHideAsync();

/** Everything that must be known before the first screen: who is signed in, to which server, and any unsent changes. */
async function start() {
  await Promise.all([loadServer(), loadAppearance(), loadPush().catch(() => {})]);
  await Promise.all([loadSession(), queue.load()]);
  queue.setUser(sessionStore.get()?.user.id ?? null);
}

function Connected() {
  const s = useSession(); const router = useRouter(); const online = onlineStore.use();
  const role = s?.user.role; const signedIn = !!s;
  useLive((e: LiveEvent) => {
    if (e.type !== 'notification') return;
    const n = e.notification;
    if (n.kind === 'alert') haptic.bad(); else haptic.tap();
    const to = toScreen(n.link, role === 'guest' ? 'guest' : 'staff');
    toast(n.title, n.link ? { label: 'Open', run: () => router.push(to as never) } : undefined);
  });
  // However the session ended, guests' details don't stay behind on the phone.
  useEffect(() => { if (!signedIn) void forgetSavedData(); }, [signedIn]);
  useEffect(() => { if (signedIn && online) { void refreshMe(); void refreshPush(); } }, [signedIn, online]);
  useEffect(() => {
    if (!signedIn || !online) return;
    const go = () => { if (queue.list().some((c) => !c.conflict)) void queue.flush(); };
    go();
    void queryClient.invalidateQueries();
    const every = setInterval(go, 15_000);
    const app = AppState.addEventListener('change', (st) => { if (st === 'active') go(); });
    return () => { clearInterval(every); app.remove(); };
  }, [signedIn, online]);
  useEffect(() => {
    conflictHandler.current = (c) => { haptic.warn(); toast(`${c.label} needs a decision`, { label: 'Review', run: () => router.push('/staff/changes') }); };
  }, [router]);
  useEffect(() => watchTaps((link) => {
    const now = sessionStore.get();
    if (now) router.push(toScreen(link, now.user.role === 'guest' ? 'guest' : 'staff') as never);
  }), [router]);
  return null;
}

export default function Root() {
  const [ready, setReady] = useState(false);
  const [fonts, fontError] = useFonts({ HankenGrotesk_400Regular, HankenGrotesk_500Medium, HankenGrotesk_600SemiBold, HankenGrotesk_700Bold, YoungSerif_400Regular });
  const { c, dark } = useTheme(); const s = useSession();
  const loaded = ready && (fonts || !!fontError);
  useEffect(() => { void start().finally(() => setReady(true)); const a = watchConnection(); const b = watchFocus(); return () => { a(); b(); }; }, []);
  useEffect(() => { if (loaded) void SplashScreen.hideAsync(); }, [loaded]);
  useEffect(() => { void SystemUI.setBackgroundColorAsync(c.bg); }, [c.bg]);
  const nav = useMemo(() => {
    const base = dark ? DarkTheme : DefaultTheme;
    return { ...base, colors: { ...base.colors, background: c.bg, card: c.surface, text: c.text, border: c.line, primary: c.brand, notification: c.bad } };
  }, [c, dark]);
  if (!loaded) return null;
  const guest = s?.user.role === 'guest';
  return (
    <SafeAreaProvider>
      {/* What was saved is shown at once, then checked against the server. */}
      <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions} onSuccess={() => void queryClient.invalidateQueries()}>
        <ThemeProvider value={nav}>
          <StatusBar style={dark ? 'light' : 'dark'} />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}>
            <Stack.Screen name="index" options={{ animation: 'none' }} />
            <Stack.Protected guard={!s}><Stack.Screen name="sign-in" options={{ animation: 'fade' }} /></Stack.Protected>
            <Stack.Protected guard={!!s && !guest}><Stack.Screen name="staff" options={{ animation: 'fade' }} /></Stack.Protected>
            <Stack.Protected guard={!!s && !!guest}><Stack.Screen name="stay" options={{ animation: 'fade' }} /></Stack.Protected>
          </Stack>
          <Connected />
          <Toaster />
          <Confirmer />
        </ThemeProvider>
      </PersistQueryClientProvider>
    </SafeAreaProvider>
  );
}
