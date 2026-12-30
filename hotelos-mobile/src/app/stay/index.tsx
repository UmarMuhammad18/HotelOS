import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { ChevronRight, Copy, LogOut, Phone, Star, Wifi } from 'lucide-react-native';
import { useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { api } from '../../lib/api';
import { onlineStore } from '../../lib/connection';
import { day, greeting, plural, requestLabel, roomTypeLabel } from '../../lib/format';
import { haptic } from '../../lib/haptics';
import { useApi, useSend } from '../../lib/query';
import type { GuestHome, Offer, RequestKind, Review, Task } from '../../lib/types';
import { font, keyShape, radius, uniform, useC } from '../../theme';
import { Button, Field, Panel, Row, Rows, Section, T, Toggle } from '../../ui/base';
import { ErrorState, Skeleton, toast } from '../../ui/feedback';
import { requestIcon, RequestRow, RequestSheet, Serif } from '../../ui/guest';
import { OfferPush, PushToggle } from '../../ui/offer-push';
import { Screen } from '../../ui/screen';
import { AppSettings, leave } from '../../ui/settings';

const quick: RequestKind[] = ['towels', 'cleaning', 'room_service', 'maintenance', 'taxi', 'wake_up'];
const clock = (t: string) => t.slice(0, 5);

export default function Stay() {
  const q = useApi<GuestHome>('/guest/stay'); const requests = useApi<Task[]>('/guest/requests'); const offers = useApi<Offer[]>('/guest/offers');
  const h = q.data;
  return (
    <Screen titleNode={h ? <Serif>{`${greeting(h.property.timezone)}, ${h.guest.firstName}`}</Serif> : <Serif>Your stay</Serif>} sub={h?.property.name}
      updatedAt={q.dataUpdatedAt || undefined} refresh={() => Promise.all([q.refetch(), requests.refetch(), offers.refetch()])}>
      {!h ? q.error ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : <Skeleton height={180} count={3} />
        : h.stay.status === 'departed' ? <Departed home={h} /> : <InHouse home={h} requests={requests.data} offers={offers.data} />}
    </Screen>
  );
}

function RoomCard({ home }: { home: GuestHome }) {
  const { stay, property } = home; const here = stay.status === 'in_house';
  const copy = async () => { await Clipboard.setStringAsync(property.wifiPassword); haptic.done(); toast('Wifi password copied'); };
  return (
    <View style={{ backgroundColor: uniform.claret, borderRadius: radius.lg, padding: 18, gap: 18 }}>
      <Row gap={18}>
        <View accessible accessibilityLabel={stay.roomNumber ? `Room ${stay.roomNumber}` : 'Room not assigned yet'} style={{ minWidth: 92, minHeight: 96, paddingHorizontal: 10, backgroundColor: uniform.blush, alignItems: 'center', justifyContent: 'center', ...keyShape, borderBottomLeftRadius: 22, borderBottomRightRadius: 22 }}>
          <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: uniform.claret, position: 'absolute', top: 9 }} />
          <T size={36} colour={uniform.claret} maxFontSizeMultiplier={1.3} style={{ fontFamily: font.display, marginTop: 16 }}>{stay.roomNumber ?? '?'}</T>
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <T weight="bold" size={18} colour={uniform.white}>{roomTypeLabel[stay.roomType]}</T>
          {here ? <T colour={uniform.blush}>{`Check out ${day(stay.checkOut)} by ${clock(property.checkOutTime)}`}</T> : <T colour={uniform.blush}>{`${stay.roomNumber ? 'Your room is' : "We'll choose your room before you arrive. It's"} ready from ${clock(property.checkInTime)}, ${day(stay.checkIn)}`}</T>}
          <T size={14} colour={uniform.blush}>{`${plural(stay.nights, 'night')}, booking ${stay.bookingRef}`}</T>
        </View>
      </Row>
      {property.wifiName ? (
        <Row gap={12} style={{ borderTopWidth: 1, borderTopColor: uniform.hairline, paddingTop: 14 }}>
          <Wifi size={22} color={uniform.window} />
          <View style={{ flex: 1 }}><T weight="semi" colour={uniform.white} selectable>{property.wifiName}</T><T colour={uniform.blush} selectable>{property.wifiPassword}</T></View>
          <Pressable accessibilityRole="button" accessibilityLabel="Copy wifi password" onPress={() => void copy()} style={({ pressed }) => ({ minHeight: 48, paddingHorizontal: 14, borderRadius: radius.md, borderWidth: 1, borderColor: uniform.blush, flexDirection: 'row', gap: 8, alignItems: 'center', opacity: pressed ? 0.6 : 1 })}><Copy size={18} color={uniform.white} /><T weight="semi" colour={uniform.white}>Copy</T></Pressable>
        </Row>
      ) : null}
    </View>
  );
}

function InHouse({ home, requests, offers }: { home: GuestHome; requests?: Task[]; offers?: Offer[] }) {
  const c = useC(); const router = useRouter(); const online = onlineStore.use(); const [kind, setKind] = useState<RequestKind | null>(null);
  const live = (requests ?? []).filter((t) => t.status !== 'done' && t.status !== 'cancelled'); const available = (offers ?? []).filter((o) => o.status === 'available');
  const dnd = useSend((on: boolean) => api<GuestHome>('/guest/preferences', { method: 'PATCH', body: { doNotDisturb: on } }), ['guest']);
  const here = home.stay.status === 'in_house';
  return (
    <>
      <RoomCard home={home} />
      {live.length ? <Section title="Your requests" side={<Button variant="quiet" label="See all" style={{ marginRight: -14 }} onPress={() => router.push('/stay/requests')} />}><Rows>{live.slice(0, 3).map((t) => <RequestRow key={t.id} task={t} />)}</Rows></Section> : null}
      {here ? <Section title="What can we bring you?">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {quick.map((k) => { const Icon = requestIcon[k]; return (
            <Pressable key={k} accessibilityRole="button" accessibilityLabel={requestLabel[k]} onPress={() => { haptic.tap(); setKind(k); }} style={({ pressed }) => ({ flexBasis: '47%', flexGrow: 1, minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.md, borderWidth: 1, borderColor: c.line, backgroundColor: pressed ? c.surface2 : c.surface })}><Icon size={22} color={c.brand} /><T weight="semi" style={{ flex: 1 }}>{requestLabel[k]}</T></Pressable>
          ); })}
        </View>
        <Button block variant="quiet" label="Something else" onPress={() => setKind('other')} />
      </Section> : null}
      <OfferPush why="We'll tell you when your request is on its way and when we reply to you. Nothing else." />
      <Panel style={{ paddingVertical: 4, gap: 0 }}>
        {here ? <Toggle label="Do not disturb" hint={(dnd.isPending ? dnd.variables : home.doNotDisturb) ? "On. We won't knock until you turn it off." : 'Nobody will knock or come in to clean'} value={dnd.isPending ? !!dnd.variables : home.doNotDisturb} busy={dnd.isPending || !online} onChange={(on) => dnd.mutate(on, { onSuccess: () => toast(on ? 'Do not disturb is on' : 'Do not disturb is off'), onError: (e) => toast.error(e) })} /> : null}
        <View style={{ borderTopWidth: here ? 1 : 0, borderTopColor: c.line }}><PushToggle hint="Request updates and replies" /></View>
      </Panel>
      {available.length ? (
        <Pressable accessibilityRole="button" onPress={() => { haptic.tap(); router.push('/stay/offers'); }}><Panel style={{ flexDirection: 'row', alignItems: 'center' }}><View style={{ flex: 1 }}><T weight="semi">{available[0].title}</T><T size={14} tone="text2">{available.length > 1 ? `And ${plural(available.length - 1, 'more offer')} for your stay` : 'An offer for your stay'}</T></View><ChevronRight size={20} color={c.text2} /></Panel></Pressable>
      ) : null}
      {home.property.phone ? <Button block size="lg" icon={Phone} label={`Call ${home.property.phone}`} accessibilityLabel={`Call reception on ${home.property.phone}`} onPress={() => void Linking.openURL(`tel:${home.property.phone.replace(/[^\d+]/g, '')}`)} /> : null}
      <AppSettings />
      <Button variant="quiet" icon={LogOut} label="Sign out" style={{ alignSelf: 'center' }} onPress={() => void leave()} />
      <RequestSheet kind={kind} onClose={() => setKind(null)} />
    </>
  );
}

function Departed({ home }: { home: GuestHome }) {
  const [rating, setRating] = useState(0); const [comment, setComment] = useState('');
  const send = useSend(() => api<Review>('/guest/review', { body: { rating, comment: comment.trim() } }), []);
  return (
    <>
      <View style={{ gap: 6 }}><Serif size={22}>{`Thank you for staying with us`}</Serif><T tone="text2">{`You've checked out of ${home.property.name}. We hope to see you again.`}</T></View>
      {send.isSuccess ? <Panel><T weight="bold">Thank you for telling us</T><T tone="text2">The team reads every review.</T></Panel> : (
        <Panel>
          <T weight="bold" size={18}>How was it?</T>
          <View accessibilityRole="radiogroup" accessibilityLabel="Rating" style={{ flexDirection: 'row', marginLeft: -8 }}>{[1, 2, 3, 4, 5].map((n) => <IconStar key={n} n={n} on={n <= rating} onPress={() => setRating(n)} />)}</View>
          <Field label="What should we know?" multiline value={comment} onChangeText={setComment} maxLength={2000} />
          <Button block size="lg" variant="primary" label="Send review" disabled={!rating || !comment.trim()} busy={send.isPending} onPress={() => send.mutate(undefined, { onSuccess: () => haptic.done(), onError: (e) => toast.error(e) })} />
        </Panel>
      )}
      <Row style={{ justifyContent: 'center' }}><Button icon={LogOut} label="Sign out" onPress={() => void leave()} /></Row>
    </>
  );
}
function IconStar({ n, on, onPress }: { n: number; on: boolean; onPress: () => void }) {
  const c = useC();
  return <Pressable accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={plural(n, 'star')} onPress={() => { haptic.tap(); onPress(); }} style={{ width: 52, height: 52, alignItems: 'center', justifyContent: 'center' }}><Star size={32} color={on ? c.roomDirty : c.lineStrong} fill={on ? c.roomDirty : 'transparent'} /></Pressable>;
}
