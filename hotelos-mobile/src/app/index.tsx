import { Redirect } from 'expo-router';
import { useSession } from '../lib/session';

export default function Index() {
  const s = useSession();
  return <Redirect href={!s ? '/sign-in' : s.user.role === 'guest' ? '/stay' : '/staff'} />;
}
