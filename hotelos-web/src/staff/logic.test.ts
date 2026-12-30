import type { Room, Task } from '../lib/types';
import { applyPatch, assignTo, board, byUrgency, countStates, filterRooms, matches, moveTo, nextStep, roomChoices, today } from './logic';

const task = (p: Partial<Task> = {}): Task => ({
  id: 't1', propertyId: 'p', ref: 'T-1', title: 'Fix tap', description: '', department: 'maintenance', priority: 'normal', status: 'open', source: 'staff',
  roomId: null, roomNumber: null, guestId: null, guestName: null, assignee: null, createdAt: '2026-01-01T10:00:00.000Z', dueAt: null, startedAt: null, completedAt: null, overdue: false, ...p,
});
const room = (p: Partial<Room> = {}): Room => ({
  id: p.number ?? '101', propertyId: 'p', number: '101', floor: 1, type: 'standard', occupied: false, housekeeping: 'clean', outOfOrder: false, doNotDisturb: false,
  arrivingToday: false, departingToday: false, rateMinor: 100, lastCleanedAt: null, note: null, guest: null, openTasks: 0, ...p,
});
const sam = { id: 's', name: 'Sam' };

describe('moving tasks', () => {
  it('puts me on unassigned work, and keeps whoever is already on it', () => {
    expect(moveTo(task(), 'assigned', 'me')).toEqual({ status: 'assigned', assigneeId: 'me' });
    expect(moveTo(task({ assignee: sam }), 'in_progress', 'me')).toEqual({ status: 'in_progress', assigneeId: 's' });
    expect(moveTo(task({ assignee: sam }), 'open', 'me')).toEqual({ status: 'open', assigneeId: null });
  });
  it('settles the status when a person is chosen or removed', () => {
    expect(assignTo(task(), 's')).toEqual({ assigneeId: 's', status: 'assigned' });
    expect(assignTo(task({ status: 'in_progress' }), 's')).toEqual({ assigneeId: 's' });
    expect(assignTo(task({ status: 'assigned' }), null)).toEqual({ assigneeId: null, status: 'open' });
  });
  it('predicts the saved task without touching the original', () => {
    const t = task({ dueAt: '2026-01-01T11:00:00.000Z' });
    const started = applyPatch(t, { status: 'in_progress', assigneeId: 's' }, [sam], '2026-01-01T12:00:00.000Z');
    expect(started).toMatchObject({ assignee: sam, startedAt: '2026-01-01T12:00:00.000Z', overdue: true });
    expect(applyPatch(started, { status: 'done' }, [], '2026-01-01T12:30:00.000Z')).toMatchObject({ overdue: false, completedAt: '2026-01-01T12:30:00.000Z' });
    expect(t.assignee).toBeNull();
  });
});

describe('the board', () => {
  it('shows a task once when it is in both lists', () => {
    const b = board([[task({ status: 'done' })], [task({ status: 'in_progress' })]], () => true);
    expect(b.in_progress).toHaveLength(1);
    expect(b.done).toHaveLength(0);
  });
  it('puts emergencies first, then late work, then priority', () => {
    const order = [task({ id: 'low', priority: 'low' }), task({ id: 'high', priority: 'high' }), task({ id: 'late', overdue: true }), task({ id: 'sos', priority: 'emergency' })].sort(byUrgency);
    expect(order.map((t) => t.id)).toEqual(['sos', 'late', 'high', 'low']);
  });
  it('searches the words people use', () => {
    const t = task({ roomNumber: '206', guestName: 'Ada Moss' });
    expect(['room 206', 'moss', 'TAP'].every((q) => matches(t, { q }))).toBe(true);
    expect(matches(t, { department: 'housekeeping' })).toBe(false);
  });
});

describe('rooms', () => {
  it('offers one next step, and none when the room is closed', () => {
    expect(nextStep(room({ housekeeping: 'dirty' }))?.to).toBe('cleaning');
    expect(nextStep(room({ housekeeping: 'inspected' }))).toBeNull();
    expect(nextStep(room({ housekeeping: 'dirty', outOfOrder: true }))).toBeNull();
  });
  it('counts and filters by state', () => {
    const list = [room({ number: '101' }), room({ number: '201', floor: 2, housekeeping: 'dirty', arrivingToday: true }), room({ number: '202', floor: 2, occupied: true })];
    expect(countStates(list)).toMatchObject({ ready: 1, dirty: 1, occupied: 1 });
    expect(filterRooms(list, { floor: '2', arriving: true }).map((r) => r.number)).toEqual(['201']);
  });
  it('offers the planned room first, then rooms not kept for someone else', () => {
    const list = [room({ number: '101', arrivingToday: true }), room({ number: '102' }), room({ number: '103', arrivingToday: true }), room({ number: '104', housekeeping: 'dirty' }), room({ number: '301', type: 'suite' })];
    const c = roomChoices(list, { roomId: '103', roomType: 'standard' });
    expect(c.right.map((r) => r.number)).toEqual(['103', '102', '101']);
    expect(c.other.map((r) => r.number)).toEqual(['301']);
  });
});

it('uses the hotel calendar, not the browser one', () => {
  const late = new Date('2026-06-30T23:30:00Z');
  expect(today('Europe/London', late)).toBe('2026-07-01');
  expect(today('America/New_York', late)).toBe('2026-06-30');
});
