import { useRouter } from 'expo-router';
import { useState } from 'react';
import { api } from '../../lib/api';
import { refreshMe } from '../../lib/auth';
import { refreshPush } from '../../lib/push';
import { haptic } from '../../lib/haptics';
import { queryClient, useSend } from '../../lib/query';
import { sessionStore, setSession, useSession } from '../../lib/session';
import { Button, Field, T } from '../../ui/base';
import { toast } from '../../ui/feedback';
import { Screen } from '../../ui/screen';
import { leave } from '../../ui/settings';

export default function Password() {
  const router = useRouter(); const s = useSession(); const forced = !!s?.user.mustChangePassword;
  const [current, setCurrent] = useState(''); const [next, setNext] = useState(''); const [again, setAgain] = useState(''); const [tried, setTried] = useState(false);
  const save = useSend(() => api('/me/password', { body: { currentPassword: current, newPassword: next } }), []);
  const short = next.length < 10; const differs = next !== again;
  const submit = () => {
    setTried(true); if (!current || short || differs) return;
    save.mutate(undefined, { onSuccess: () => { haptic.done(); toast('Password changed');
      if (forced) { const now = sessionStore.get(); if (now) setSession({ ...now, user: { ...now.user, mustChangePassword: false } }); void queryClient.resetQueries(); void refreshPush(); void refreshMe(); return; }
      void refreshMe(); if (router.canGoBack()) router.back(); else router.replace('/staff'); } });
  };
  return (
    <Screen back={!forced} title={forced ? 'Choose your own password' : 'Change password'} footer={<Button block size="lg" variant="primary" label="Save password" busy={save.isPending} onPress={submit} />}>
      {forced ? <T tone="text2">You signed in with a temporary password. Choose one only you know.</T> : null}
      <Field label={forced ? 'Temporary password' : 'Current password'} secureTextEntry autoComplete="current-password" textContentType="password" value={current} onChangeText={setCurrent} error={tried && !current ? 'Enter your current password.' : save.error?.message ?? null} />
      <Field label="New password" hint="At least 10 characters" secureTextEntry autoComplete="new-password" textContentType="newPassword" value={next} onChangeText={setNext} error={tried && short ? 'Use at least 10 characters.' : null} />
      <Field label="New password again" secureTextEntry autoComplete="new-password" textContentType="newPassword" value={again} onChangeText={setAgain} onSubmitEditing={submit} error={tried && differs ? "The two new passwords don't match." : null} />
      {forced ? <Button variant="quiet" label="Sign out" onPress={() => void leave()} /> : null}
    </Screen>
  );
}
