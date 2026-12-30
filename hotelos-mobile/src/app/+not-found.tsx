import { useRouter } from 'expo-router';
import { Button } from '../ui/base';
import { Empty } from '../ui/feedback';
import { Screen } from '../ui/screen';

export default function NotFound() {
  const router = useRouter();
  return <Screen title="Not found" back><Empty title="That screen doesn't exist" action={<Button label="Go to the start" onPress={() => router.replace('/')} />}>The link may be old, or meant for the web app.</Empty></Screen>;
}
