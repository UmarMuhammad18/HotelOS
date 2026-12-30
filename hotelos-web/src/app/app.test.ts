import { landing, toSession } from '../auth/landing';
import type { Room, User } from '../lib/types';
import { matchRooms } from './Command';
import { navFor, sectionOf } from './nav';
import { passwordProblem } from './Password';
import { resolveTheme } from './theme';

it('shows each role its own pages', () => {
  const labels = (r: 'staff' | 'manager' | 'admin') => navFor(r).map((n) => n.label);
  expect(labels('staff')).toEqual(['Today', 'Rooms', 'Tasks', 'Guests', 'Inbox', 'Handover']);
  expect(labels('manager')).toContain('Activity log');
  expect(labels('manager')).not.toContain('Settings');
  expect(labels('admin')).toEqual(expect.arrayContaining(['Portfolio', 'Settings', 'Revenue']));
});
it('keeps a section lit on its detail pages', () => {
  expect(sectionOf('/app/guests/9', navFor('staff'))?.label).toBe('Guests');
  expect(sectionOf('/app', navFor('staff'))?.label).toBe('Today');
});
it('returns people to where they were going, on their own side only', () => {
  expect(landing('staff', '/app/tasks?assignee=me')).toBe('/app/tasks?assignee=me');
  expect(landing('staff', '/stay')).toBe('/app');
  expect(landing('guest', '/app/rooms')).toBe('/stay');
  expect(landing('admin', '//evil.example')).toBe('/app');
});
it('gives a guest no property', () => {
  expect(toSession({ token: 't', user: { role: 'guest' } as User })).toMatchObject({ properties: [], propertyId: null });
});
it('checks a new password before sending it', () => {
  expect(passwordProblem('old', 'short', 'short')).toMatch(/10 characters/);
  expect(passwordProblem('old', 'long enough one', 'long enough two')).toMatch(/do not match/);
  expect(passwordProblem('old', 'long enough one', 'long enough one')).toBeNull();
});
it('finds rooms by number and follows the device theme', () => {
  const rooms = [{ number: '206' }, { number: '306' }] as Room[];
  expect(matchRooms(rooms, 'Room 20')).toEqual([rooms[0]]);
  expect(matchRooms(rooms, 'AC broken in 206')).toEqual([]);
  expect(resolveTheme('system', true)).toBe('dark');
  expect(resolveTheme('light', true)).toBe('light');
});
