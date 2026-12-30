import type { Room } from './types';

export type RoomState = 'ready' | 'occupied' | 'dirty' | 'cleaning' | 'ooo';
export const roomStates: RoomState[] = ['ready', 'occupied', 'dirty', 'cleaning', 'ooo'];
/** Same rule as the web rack, so a key is the same colour on every screen. */
export const roomState = (r: Pick<Room, 'occupied' | 'housekeeping' | 'outOfOrder'>): RoomState =>
  r.outOfOrder ? 'ooo' : r.housekeeping === 'cleaning' ? 'cleaning' : r.occupied ? 'occupied' : r.housekeeping === 'dirty' ? 'dirty' : 'ready';
export const roomStateLabel: Record<RoomState, string> = { ready: 'Ready', occupied: 'Occupied', dirty: 'Needs cleaning', cleaning: 'Being cleaned', ooo: 'Out of order' };
export const byNumber = (a: { number: string }, b: { number: string }) => a.number.localeCompare(b.number, undefined, { numeric: true });
