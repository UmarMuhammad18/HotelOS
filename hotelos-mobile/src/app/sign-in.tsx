import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Rect } from 'react-native-svg';
import { ApiError } from '../lib/api';
import { signIn, signInDemo, signInGuest } from '../lib/auth';
import { haptic } from '../lib/haptics';
import { useConfig } from '../lib/query';
import { cleanServerAddress, defaultServer, saveServer, serverStore } from '../lib/server';
import { endedStore } from '../lib/session';
import type { Role } from '../lib/types';
import { font, keyShape, space, uniform, useC } from '../theme';
import { Button, Field, Segmented, T } from '../ui/base';
import { messageOf, Sheet, toast } from '../ui/feedback';

const demoRoles: { as: Role; label: string; note: string }[] = [
  { as: 'staff', label: 'Housekeeper', note: 'Tasks and rooms' }, { as: 'manager', label: 'Manager', note: 'The day at a glance' },
  { as: 'admin', label: 'Head office', note: 'Three hotels' }, { as: 'guest', label: 'Guest', note: 'A stay' },
];

export default function SignIn() {
  const c = useC(); const insets = useSafeAreaInsets(); const config = useConfig(); const ended = endedStore.use(); const server = serverStore.use();
  const [as, setAs] = useState<'team' | 'guest'>('team');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [ref, setRef] = useState(''); const [last, setLast] = useState('');
  const [busy, setBusy] = useState<string | null>(null); const [error, setError] = useState<string | null>(null); const [choosing, setChoosing] = useState(false);
  const run = async (key: string, f: () => Promise<unknown>) => {
    setBusy(key); setError(null);
    try { await f(); haptic.done(); } catch (e) { haptic.bad(); setError(messageOf(e)); setBusy(null); if (e instanceof ApiError && e.code === 'no_server') setChoosing(true); }
  };
  const submit = () => {
    if (as === 'team') { if (!email.trim() || !password) return setError('Enter your email and password.'); void run('form', () => signIn(email, password)); }
    else { if (!ref.trim() || !last.trim()) return setError('Enter your booking reference and last name.'); void run('form', () => signInGuest(ref, last)); }
  };
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <StatusBar style="light" />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + 24 }}>
        <View style={{ backgroundColor: uniform.claret, paddingTop: insets.top + 28, paddingBottom: 24, paddingHorizontal: 20, overflow: 'hidden' }}>
          <View style={{ width: '100%', maxWidth: 480, alignSelf: 'center', gap: 18 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}><Mark /><T size={22} weight="bold" colour={uniform.white}>HotelOS</T></View>
            <T accessibilityRole="header" size={28} colour={uniform.white} style={{ fontFamily: font.display }}>{as === 'team' ? 'Every key in its place' : 'Your stay, in your pocket'}</T>
          </View>
        </View>
        <View style={{ width: '100%', maxWidth: 520, alignSelf: 'center', padding: 20, gap: space.s5 }}>
          {ended ? <T weight="semi" tone="warn" accessibilityRole="alert">{ended}</T> : null}
          <Segmented label="Who is signing in" value={as} onChange={(v) => { setAs(v); setError(null); }} options={[{ value: 'team', label: 'Hotel team' }, { value: 'guest', label: 'Guest' }]} />
          <View style={{ gap: 16 }}>
            {as === 'team' ? <>
              <Field key="email" label="Work email" value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="username" keyboardType="email-address" inputMode="email" returnKeyType="next" />
              <Field key="password" label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" textContentType="password" returnKeyType="go" onSubmitEditing={submit} />
            </> : <>
              <Field key="ref" label="Booking reference" hint="It's in your confirmation email, like BK-1000." value={ref} onChangeText={setRef} autoCapitalize="characters" autoCorrect={false} returnKeyType="next" />
              <Field key="last" label="Last name" value={last} onChangeText={setLast} autoCorrect={false} autoComplete="family-name" returnKeyType="go" onSubmitEditing={submit} />
            </>}
            {error ? <T weight="semi" tone="bad" accessibilityRole="alert" accessibilityLiveRegion="assertive">{error}</T> : null}
            <Button block size="lg" variant="primary" label={as === 'team' ? 'Sign in' : 'Open my stay'} busy={busy === 'form'} disabled={!!busy && busy !== 'form'} onPress={submit} />
          </View>
          {config.data?.demoMode ? (
            <View style={{ gap: 12 }}>
              <View style={{ gap: 2 }}><T weight="bold" size={18} accessibilityRole="header">Look around the demo</T><T size={14} tone="text2">Aldermoor Hotels is a made-up company with made-up guests.</T></View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {demoRoles.map((r) => (
                  <Pressable key={r.as} accessibilityRole="button" accessibilityLabel={`Open the demo as ${r.label}. ${r.note}`} accessibilityState={{ busy: busy === r.as, disabled: !!busy }} disabled={!!busy} onPress={() => void run(r.as, () => signInDemo(r.as))}
                    style={({ pressed }) => ({ flexBasis: '47%', flexGrow: 1, minHeight: 72, paddingHorizontal: 14, paddingVertical: 12, justifyContent: 'center', backgroundColor: c.brandSoft, opacity: pressed || (busy && busy !== r.as) ? 0.6 : 1, ...keyShape, borderBottomLeftRadius: 16, borderBottomRightRadius: 16 })}>
                    <T weight="bold" colour={c.onBrandSoft}>{busy === r.as ? 'Opening' : r.label}</T><T size={14} colour={c.onBrandSoft}>{r.note}</T>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
          <View style={{ alignItems: 'center', gap: 2, marginTop: 'auto' }}>
            {config.error ? <T size={14} tone="text2" centre>{server ? "This server isn't answering right now." : 'No server has been set up yet.'}</T> : null}
            <Button variant="quiet" label="Connect to a different server" onPress={() => setChoosing(true)} />
          </View>
        </View>
      </ScrollView>
      {choosing ? <ServerSheet onClose={() => setChoosing(false)} /> : null}
    </KeyboardAvoidingView>
  );
}

const Mark = () => <Svg width={40} height={40} viewBox="0 0 32 32"><Rect width={32} height={32} rx={7} fill={uniform.blush} /><Rect x={7} y={6} width={4.5} height={20} fill={uniform.claret} /><Rect x={20.5} y={6} width={4.5} height={20} fill={uniform.claret} /><Rect x={13.75} y={13.75} width={4.5} height={4.5} fill={uniform.claret} /></Svg>;

function ServerSheet({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState(serverStore.get()); const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const save = async () => {
    const url = cleanServerAddress(text);
    if (!url) { setError('Enter an address like hotelos.yourhotel.com.'); return; }
    setBusy(true); setError(null);
    const stop = new AbortController(); const limit = setTimeout(() => stop.abort(), 8000);
    try {
      const res = await fetch(`${url}/api/health`, { signal: stop.signal });
      const body = await res.json().catch(() => null) as { status?: string } | null;
      if (!res.ok || body?.status !== 'ok') throw new Error();
      saveServer(url); onClose(); toast('Connected');
    } catch { setError(url.startsWith('http://') ? "HotelOS didn't answer there. Outside your own network, the address must start with https." : "HotelOS didn't answer there. Check the address with your manager."); } finally { clearTimeout(limit); setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} title="Connect to a different server">
      <T tone="text2">Only change this if your hotel runs its own copy of HotelOS.</T>
      <Field label="Server address" value={text} onChangeText={setText} autoCapitalize="none" autoCorrect={false} keyboardType="url" inputMode="url" error={error} onSubmitEditing={() => void save()} />
      <Button block size="lg" variant="primary" label="Connect" busy={busy} onPress={() => void save()} />
      {defaultServer && serverStore.get() !== defaultServer ? <Button block label="Use the usual server" onPress={() => { saveServer(null); onClose(); }} /> : null}
    </Sheet>
  );
}
