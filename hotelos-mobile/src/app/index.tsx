import { usePathname, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { useSession } from '../lib/session';

/** Sends people to their side of the app. Also where the app lands when a session ends. */
export default function Index() {
  const s = useSession(); const router = useRouter(); const here = usePathname() === '/';
  const to = !s ? '/sign-in' : s.user.role === 'guest' ? '/stay' : '/staff';
  // When a session starts or ends, the guards in _layout bring this screen back without a focus event, so <Redirect>
  // never fires and the screen stays blank. Go by the address instead, and ask again if the next screen isn't allowed yet.
  useEffect(() => {
    if (!here) return;
    router.replace(to);
    const t = setInterval(() => router.replace(to), 100);
    return () => clearInterval(t);
  }, [here, router, to]);
  return null;
}
