import { BedDouble, BrushCleaning, Check, Timer, Wrench, type LucideIcon } from 'lucide-react-native';
import { memo, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { haptic } from '../lib/haptics';
import { plural } from '../lib/format';
import { byNumber, roomState, roomStateLabel, roomStates, type RoomState } from '../lib/rooms';
import type { Room } from '../lib/types';
import { keyShape, useC, type Colours } from '../theme';
import { T } from './base';

export const stateColour = (c: Colours, s: RoomState) => ({ ready: c.roomReady, occupied: c.roomOccupied, dirty: c.roomDirty, cleaning: c.roomCleaning, ooo: c.roomOoo })[s];
export const stateIcon: Record<RoomState, LucideIcon> = { ready: Check, occupied: BedDouble, dirty: BrushCleaning, cleaning: Timer, ooo: Wrench };
const GAP = 5;

/** Diagonal hatching, so an out of order room reads without colour. */
function Hatch({ colour }: { colour: string }) {
  let d = ''; for (let x = -60; x < 140; x += 12) d += `M${x} 80L${x + 80} 0`;
  return <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden', ...keyShape }}><Svg width={140} height={80}><Path d={d} stroke={colour} strokeWidth={5} opacity={0.16} /></Svg></View>;
}

const Key = memo(function Key({ room, width, dim, onSelect }: { room: Room; width: number; dim: boolean; onSelect: (id: string) => void }) {
  const c = useC(); const s = roomState(room); const ink = s === 'dirty' ? c.onKeyDirty : c.onKey; const Icon = stateIcon[s];
  const extras = [room.doNotDisturb && 'do not disturb', room.arrivingToday && 'arriving today', room.departingToday && 'leaving today', room.openTasks > 0 && plural(room.openTasks, 'open task')].filter(Boolean);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Room ${room.number}, ${[roomStateLabel[s].toLowerCase(), ...extras].join(', ')}`} onPress={() => { haptic.tap(); onSelect(room.id); }}
      style={({ pressed }) => ({ width, height: 52, alignItems: 'center', justifyContent: 'center', backgroundColor: stateColour(c, s), opacity: dim ? 0.22 : pressed ? 0.8 : 1, ...keyShape })}>
      {s === 'ooo' ? <Hatch colour={ink} /> : null}
      <T size={16} weight="bold" colour={ink} tabular maxFontSizeMultiplier={1.25} style={{ lineHeight: 19 }}>{room.number}</T>
      <Icon size={14} color={ink} strokeWidth={2.4} />
      {room.openTasks > 0 ? <View style={{ position: 'absolute', top: -5, right: -3, minWidth: 20, height: 20, paddingHorizontal: 4, borderRadius: 10, backgroundColor: c.surface, borderWidth: 1.5, borderColor: stateColour(c, s), alignItems: 'center', justifyContent: 'center' }}><T size={13} weight="bold" maxFontSizeMultiplier={1} style={{ fontSize: 12, lineHeight: 15 }}>{room.openTasks}</T></View> : null}
    </Pressable>
  );
});

/** The key rack: one key per room, floors stacked like the building, top floor first. */
export function Rack({ rooms, only, onSelect }: { rooms: Room[]; only?: RoomState | null; onSelect: (id: string) => void }) {
  const [wide, setWide] = useState(0);
  const floors = useMemo(() => [...new Set(rooms.map((r) => r.floor))].sort((a, b) => b - a).map((f) => ({ f, rooms: rooms.filter((r) => r.floor === f).sort(byNumber) })), [rooms]);
  const most = Math.max(1, ...floors.map((x) => x.rooms.length));
  const fit = Math.max(1, Math.floor((wide + GAP) / (54 + GAP)));
  // Prefer a column count that divides the floor evenly, so floors look like floors.
  const columns = most <= fit ? Math.max(most, 4) : [fit, fit - 1].find((n) => n > 2 && most % n === 0) ?? fit;
  const width = Math.floor((wide - GAP * (columns - 1)) / columns);
  return (
    <View style={{ gap: 12 }}>
      {floors.map(({ f, rooms: list }) => (
        <View key={f} style={{ flexDirection: 'row', gap: 10 }}>
          <View accessible accessibilityLabel={`Floor ${f}`} style={{ width: 18, height: 52, justifyContent: 'center' }}><T size={14} weight="semi" tone="text2" tabular maxFontSizeMultiplier={1.2}>{f}</T></View>
          <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: GAP, rowGap: GAP + 2 }} onLayout={(e) => setWide(Math.floor(e.nativeEvent.layout.width))}>
            {wide ? list.map((r) => <Key key={r.id} room={r} width={width} dim={!!only && roomState(r) !== only} onSelect={onSelect} />) : <View style={{ height: 52 }} />}
          </View>
        </View>
      ))}
    </View>
  );
}
/** The legend doubles as the filter. */
export function RackLegend({ rooms, only, onChange }: { rooms: Room[]; only: RoomState | null; onChange: (s: RoomState | null) => void }) {
  const c = useC();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {roomStates.map((s) => {
        const n = rooms.filter((r) => roomState(r) === s).length; const on = only === s; const Icon = stateIcon[s];
        return (
          <Pressable key={s} accessibilityRole="button" accessibilityState={{ selected: on }} aria-pressed={on} accessibilityLabel={`${roomStateLabel[s]}, ${plural(n, 'room')}`} accessibilityHint={on ? 'Shows every room' : 'Highlights only these rooms'} onPress={() => { haptic.tap(); onChange(on ? null : s); }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 44, paddingLeft: 7, paddingRight: 11, borderRadius: 8, borderWidth: on ? 2 : 1, margin: on ? 0 : 1, borderColor: on ? c.text : c.line, backgroundColor: c.surface }}>
            <View style={{ width: 22, height: 26, backgroundColor: stateColour(c, s), alignItems: 'center', justifyContent: 'center', borderTopLeftRadius: 2, borderTopRightRadius: 2, borderBottomLeftRadius: 6, borderBottomRightRadius: 6 }}><Icon size={13} color={s === 'dirty' ? c.onKeyDirty : c.onKey} strokeWidth={2.4} /></View>
            <T size={14} weight="medium" maxFontSizeMultiplier={1.5}>{roomStateLabel[s]}</T><T size={14} weight="bold" tabular maxFontSizeMultiplier={1.5}>{n}</T>
          </Pressable>
        );
      })}
    </View>
  );
}
/** The whole hotel at a glance: every room as a sliver of a key. */
export function MiniRack({ rooms }: { rooms: Room[] }) {
  const c = useC();
  const floors = [...new Set(rooms.map((r) => r.floor))].sort((a, b) => b - a);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={roomStates.map((s) => `${rooms.filter((r) => roomState(r) === s).length} ${roomStateLabel[s].toLowerCase()}`).join(', ')} style={{ gap: 3 }}>
      {floors.map((f) => <View key={f} style={{ flexDirection: 'row', gap: 3 }}>{rooms.filter((r) => r.floor === f).sort(byNumber).map((r) => <View key={r.id} style={{ flex: 1, height: 14, backgroundColor: stateColour(c, roomState(r)), borderTopLeftRadius: 1, borderTopRightRadius: 1, borderBottomLeftRadius: 4, borderBottomRightRadius: 4 }} />)}</View>)}
    </View>
  );
}
/** A single key carrying a room number, used wherever a room is mentioned. */
export function RoomKey({ number, state, size = 'md' }: { number: string | null; state?: RoomState; size?: 'md' | 'lg' }) {
  const c = useC(); const big = size === 'lg';
  const bg = state ? stateColour(c, state) : c.brandSoft; const ink = state ? state === 'dirty' ? c.onKeyDirty : c.onKey : c.onBrandSoft;
  return <View importantForAccessibility="no" style={{ minWidth: big ? 84 : 50, minHeight: big ? 76 : 44, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: number ? bg : c.surface2, ...keyShape, ...(big ? { borderBottomLeftRadius: 16, borderBottomRightRadius: 16 } : null) }}><T size={big ? 28 : 16} weight="bold" tabular maxFontSizeMultiplier={1.4} colour={number ? ink : c.text3}>{number ?? '–'}</T></View>;
}
