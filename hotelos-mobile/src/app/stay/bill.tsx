import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { CreditCard, Info } from 'lucide-react-native';
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { api, ApiError } from '../../lib/api';
import { onlineStore } from '../../lib/connection';
import { day, money } from '../../lib/format';
import { haptic } from '../../lib/haptics';
import { useApi, useSend } from '../../lib/query';
import type { Folio, FolioLine, GuestHome, Stay } from '../../lib/types';
import { useC } from '../../theme';
import { Button, Notice, Panel, Row, Section, T } from '../../ui/base';
import { confirm, Empty, ErrorState, Skeleton, toast } from '../../ui/feedback';
import { Serif } from '../../ui/guest';
import { Screen } from '../../ui/screen';

export default function Bill() {
  const c = useC(); const router = useRouter(); const online = onlineStore.use(); const q = useApi<Folio>('/guest/folio'); const home = useApi<GuestHome>('/guest/stay').data;
  const [atDesk, setAtDesk] = useState(false); const [due, setDue] = useState<string | null>(null);
  const pay = useSend(() => api<{ status: 'redirect'; url: string } | { status: 'pay_at_desk' }>('/guest/folio/pay', { method: 'POST' }), []);
  const leave = useSend(() => api<{ stay: Stay; folio: Folio }>('/guest/checkout', { method: 'POST' }), ['guest']);
  const f = q.data; const here = home?.stay.status === 'in_house';
  const startPay = () => pay.mutate(undefined, {
    onSuccess: async (r) => {
      if (r.status === 'pay_at_desk') { setAtDesk(true); return; }
      if (!/^https:\/\//i.test(r.url)) { toast.error("The payment page couldn't be opened. Please pay at reception."); return; }
      try { await WebBrowser.openBrowserAsync(r.url); } catch { await Linking.openURL(r.url); }
      setDue(null); await q.refetch();
    }, onError: (e) => toast.error(e),
  });
  const checkOut = async () => {
    const early = home && new Date().toLocaleDateString('en-CA', { timeZone: home.property.timezone }) < home.stay.checkOut ? `You're booked until ${day(home.stay.checkOut)}, so this ends your stay early. ` : '';
    if (!(await confirm({ title: 'Check out now?', body: `${early}Please leave your room first and take everything with you. Housekeeping starts on the room once you check out.`, action: 'Check out', cancel: 'Not yet' }))) return;
    leave.mutate(undefined, { onSuccess: () => { haptic.done(); router.navigate('/stay'); }, onError: (e) => { if (e instanceof ApiError && e.code === 'balance_due') { haptic.warn(); setDue(e.message); } else toast.error(e); } });
  };
  const days = f ? [...new Set(f.lines.map((l) => l.date))].sort() : [];
  return (
    <Screen titleNode={<Serif>Your bill</Serif>} sub={home ? `${home.stay.roomNumber ? `Room ${home.stay.roomNumber}, booking ` : 'Booking '}${home.stay.bookingRef}` : undefined} updatedAt={q.dataUpdatedAt || undefined} refresh={q.refetch}
      footer={f && (f.balanceMinor > 0 || here) ? <>
        {f.balanceMinor > 0 ? <Button block size="lg" variant="primary" icon={CreditCard} label={`Pay ${money(f.balanceMinor, f.currency)}`} busy={pay.isPending} disabled={!online} onPress={startPay} /> : null}
        {here ? <Button block size="lg" variant={f.balanceMinor > 0 ? 'secondary' : 'primary'} label="Check out" busy={leave.isPending} disabled={!online} onPress={() => void checkOut()} /> : null}
      </> : undefined}>
      {!f ? q.error ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : <Skeleton height={110} count={3} /> : <>
        <View style={{ gap: 2 }}><T tone="text2">{f.balanceMinor > 0 ? 'Left to pay' : 'All paid'}</T><T size={36} weight="bold" tabular>{money(Math.max(0, f.balanceMinor), f.currency)}</T></View>
        {due ? <Notice tone="warn" icon={Info} title="Your bill needs settling first">{due}</Notice> : null}
        {atDesk ? <Notice tone="info" icon={Info} title="Please pay at reception">Online payment isn't available at this hotel. Reception can take your card and check you out.</Notice> : null}
        {!f.lines.length ? <Empty title="Nothing on your bill yet">Your room and any extras appear here as they're added.</Empty> : days.map((d) => (
          <Section key={d} title={day(d)}><Panel style={{ gap: 10 }}>{f.lines.filter((l) => l.date === d).map((l) => <Line key={l.id} line={l} currency={f.currency} />)}</Panel></Section>
        ))}
        {f.lines.length ? <View style={{ gap: 8, borderTopWidth: 1, borderTopColor: c.lineStrong, paddingTop: 14 }}>
          <Total label="Total" value={money(f.totalMinor, f.currency)} />{f.paidMinor ? <Total label="Paid" value={money(-Math.abs(f.paidMinor), f.currency)} /> : null}<Total label="Left to pay" value={money(Math.max(0, f.balanceMinor), f.currency)} strong />
        </View> : null}
      </>}
    </Screen>
  );
}
const Line = ({ line, currency }: { line: FolioLine; currency: string }) => <Row between gap={16} style={{ alignItems: 'flex-start' }}><T style={{ flex: 1 }}>{line.description}</T><T weight="semi" tabular tone={line.category === 'payment' ? 'ok' : 'text'}>{money(line.amountMinor, currency)}</T></Row>;
const Total = ({ label, value, strong }: { label: string; value: string; strong?: boolean }) => <Row between><T weight={strong ? 'bold' : 'regular'} size={strong ? 18 : 16}>{label}</T><T weight={strong ? 'bold' : 'semi'} size={strong ? 18 : 16} tabular>{value}</T></Row>;
