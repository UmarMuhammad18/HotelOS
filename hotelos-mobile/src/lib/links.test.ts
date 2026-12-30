import assert from 'node:assert/strict';
import { it } from 'node:test';
import { toScreen } from './links.ts';

it('opens the right staff screen for each kind of link', () => {
  assert.equal(toScreen('/app/tasks?task=t-9', 'staff'), '/staff/task/t-9');
  assert.equal(toScreen('/app/tasks/t-9', 'staff'), '/staff/task/t-9');
  assert.equal(toScreen('/app/tasks', 'staff'), '/staff/shift');
  assert.equal(toScreen('/app/rooms?room=r1&x=2', 'staff'), '/staff/room/r1');
  assert.equal(toScreen('/app/inbox/s%201', 'staff'), '/staff/thread/s%201');
  assert.equal(toScreen('/app/inbox?stay=s1', 'staff'), '/staff/thread/s1');
  assert.equal(toScreen('https://hotel.example/app/handover', 'staff'), '/staff/handover');
  assert.equal(toScreen('hotelos://staff/task/t1', 'staff'), '/staff/task/t1');
  assert.equal(toScreen('hotelos:///staff/task/t1', 'staff'), '/staff/task/t1');
  assert.equal(toScreen(null, 'staff'), '/staff');
});
it('keeps guests inside the guest app', () => {
  assert.equal(toScreen('/stay/requests', 'guest'), '/stay/requests');
  assert.equal(toScreen('/app/tasks?task=t-9', 'guest'), '/stay');
  assert.equal(toScreen('https://elsewhere.example/x', 'guest'), '/stay');
});
