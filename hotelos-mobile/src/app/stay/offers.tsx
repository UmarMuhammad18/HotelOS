import { Check } from 'lucide-react-native';
import { View } from 'react-native';
import { api } from '../../lib/api';
import { onlineStore } from '../../lib/connection';
import { money } from '../../lib/format';
import { haptic } from '../../lib/haptics';
import { useApi, useSend } from '../../lib/query';
import type { GuestHome, Offer } from '../../lib/types';
import { Button, Panel, Row, T, Tag } from '../../ui/base';
import { confirm, Empty, ErrorState, Skeleton, toast } from '../../ui/feedback';
import { Serif } from '../../ui/guest';
import { Screen } from '../../ui/screen';

export default function Offers() {
  const q = useApi<Offer[]>('/guest/offers'); const currency = useApi<GuestHome>('/guest/stay').data?.property.currency; const online = onlineStore.use();
  const take = useSend((id: string) => api<Offer>(`/guest/offers/${id}/accept`, { method: 'POST' }), ['guest']);
  const accept = async (o: Offer) => {
    const price = money(o.priceMinor, currency);
    if (await confirm({ title: o.title, body: o.priceMinor ? `${price} is added to your room bill.` : "There's no charge for this.", action: o.priceMinor ? `Add for ${price}` : 'Add to my stay', cancel: 'Not now' })) take.mutate(o.id, { onSuccess: () => { haptic.done(); toast(`${o.title} added to your stay`); }, onError: (e) => toast.error(e) });
  };
  return (
    <Screen titleNode={<Serif>For your stay</Serif>} updatedAt={q.dataUpdatedAt || undefined} refresh={q.refetch}>
      {!q.data ? q.error ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : <Skeleton height={150} count={3} />
        : !q.data.length ? <Empty title="No offers right now">If something comes up that suits your stay, it appears here.</Empty>
          : <View style={{ gap: 12 }}>{q.data.map((o) => (
            <Panel key={o.id}>
              <Row between gap={16} style={{ alignItems: 'flex-start' }}><Serif size={22} style={{ flex: 1 }}>{o.title}</Serif><T weight="bold" size={18} tabular>{o.priceMinor ? money(o.priceMinor, currency) : 'Free'}</T></Row>
              <T tone="text2">{o.description}</T>
              {o.status === 'accepted' ? <Tag tone="ok" icon={Check}>Added to your stay</Tag> : <Button label="Add to my stay" accessibilityLabel={`Add ${o.title} to my stay`} disabled={!online || take.isPending} busy={take.isPending && take.variables === o.id} onPress={() => void accept(o)} />}
            </Panel>
          ))}</View>}
    </Screen>
  );
}
