import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ChangeQueue, type Change, type NewChange, type Remote } from './queue.ts';

class Fail extends Error { status: number; constructor(status: number, message = 'nope') { super(message); this.status = status; } }

function setup(stored: Change[] | null = null) {
  const world = {
    online: true, disk: stored, sent: [] as string[], applied: [] as string[], conflicts: [] as string[],
    remote: {} as Record<string, string>, failWith: null as null | ((c: Change) => Error | null), n: 0,
  };
  const queue = new ChangeQueue({
    load: async () => world.disk,
    save: async (items) => { world.disk = structuredClone(items); },
    send: async (c) => {
      if (!world.online) throw new Fail(0);
      const e = world.failWith?.(c); if (e) throw e;
      world.sent.push(`${c.entityId}:${c.to}`); world.remote[c.entityId] = c.to;
      return { id: c.entityId };
    },
    current: async (c): Promise<Remote> => {
      if (!world.online) throw new Fail(0);
      return { state: world.remote[c.entityId] ?? c.from, describe: `now ${world.remote[c.entityId]}` };
    },
    applied: (c) => { world.applied.push(c.id); },
    conflicted: (c) => { world.conflicts.push(c.id); },
    changed: () => {},
    id: () => `c${++world.n}`,
  });
  queue.setUser('u1');
  return { queue, world };
}
const room = (entityId: string, from: string, to: string, userId = 'u1'): NewChange =>
  ({ userId, propertyId: 'p1', entity: 'room', entityId, label: `Room ${entityId}`, action: to, body: { housekeeping: to }, from, to });

describe('change queue', () => {
  it('sends straight away when online', async () => {
    const { queue, world } = setup();
    queue.add(room('203', 'dirty', 'cleaning'));
    await queue.flush();
    assert.deepEqual(world.sent, ['203:cleaning']);
    assert.equal(queue.list().length, 0);
  });

  it('keeps changes offline and replays them in the order they were made', async () => {
    const { queue, world } = setup();
    world.online = false;
    queue.add(room('203', 'dirty', 'cleaning')); await queue.flush();
    queue.add(room('110', 'dirty', 'cleaning')); await queue.flush();
    queue.add(room('203', 'cleaning', 'clean')); await queue.flush();
    assert.equal(queue.list().length, 3);
    assert.deepEqual(world.sent, []);
    world.online = true;
    await queue.flush();
    assert.deepEqual(world.sent, ['203:cleaning', '110:cleaning', '203:clean']);
    assert.equal(queue.list().length, 0);
    assert.deepEqual(world.conflicts, []);
  });

  it('survives the app being closed', async () => {
    const first = setup();
    first.world.online = false;
    first.queue.add(room('203', 'dirty', 'cleaning')); await first.queue.flush();
    const second = setup(first.world.disk);
    await second.queue.load();
    assert.equal(second.queue.list().length, 1);
    await second.queue.flush();
    assert.deepEqual(second.world.sent, ['203:cleaning']);
  });

  it('holds a conflict and the changes built on it, while other rooms carry on', async () => {
    const { queue, world } = setup();
    world.online = false;
    const a = queue.add(room('203', 'dirty', 'cleaning')); await queue.flush();
    queue.add(room('203', 'cleaning', 'clean'));
    queue.add(room('110', 'dirty', 'cleaning'));
    world.remote['203'] = 'inspected';
    world.online = true;
    await queue.flush();
    assert.deepEqual(world.sent, ['110:cleaning']);
    assert.deepEqual(world.conflicts, [a.id]);
    assert.equal(queue.list()[0].conflict?.now, 'inspected');
    assert.equal(queue.list().length, 2);
  });

  it('keeping theirs drops the conflict and what followed from it', async () => {
    const { queue, world } = setup();
    world.online = false;
    const a = queue.add(room('203', 'dirty', 'cleaning')); await queue.flush();
    queue.add(room('203', 'cleaning', 'clean'));
    world.remote['203'] = 'inspected'; world.online = true;
    await queue.flush();
    queue.discard(a.id);
    assert.equal(queue.list().length, 0);
    assert.equal(world.remote['203'], 'inspected');
  });

  it('using mine sends it, and the changes that followed', async () => {
    const { queue, world } = setup();
    world.online = false;
    const a = queue.add(room('203', 'dirty', 'cleaning')); await queue.flush();
    queue.add(room('203', 'cleaning', 'clean'));
    world.remote['203'] = 'inspected'; world.online = true;
    await queue.flush();
    await queue.force(a.id);
    assert.deepEqual(world.sent, ['203:cleaning', '203:clean']);
    assert.equal(queue.list().length, 0);
  });

  it('raises the conflict again if the server moved while deciding', async () => {
    const { queue, world } = setup();
    world.online = false;
    const a = queue.add(room('203', 'dirty', 'cleaning')); await queue.flush();
    world.remote['203'] = 'inspected'; world.online = true;
    await queue.flush();
    world.remote['203'] = 'clean';
    await queue.force(a.id);
    assert.deepEqual(world.sent, []);
    assert.equal(queue.list()[0].conflict?.now, 'clean');
  });

  it('treats a change the server already has as done, for replies lost on the way back', async () => {
    const { queue, world } = setup();
    world.online = false;
    const a = queue.add(room('203', 'dirty', 'cleaning')); await queue.flush();
    world.remote['203'] = 'cleaning'; world.online = true;
    await queue.flush();
    assert.deepEqual(world.sent, []);
    assert.deepEqual(world.applied, [a.id]);
    assert.equal(queue.list().length, 0);
  });

  it('surfaces a rejected change with the server\'s own words', async () => {
    const { queue, world } = setup();
    world.failWith = () => new Fail(403, "You can't change this room.");
    queue.add(room('203', 'dirty', 'cleaning'));
    await queue.flush();
    assert.equal(queue.list()[0].conflict?.kind, 'rejected');
    assert.equal(queue.list()[0].conflict?.message, "You can't change this room.");
  });

  it('waits through server errors but gives up eventually, so one bad change cannot block a shift', async () => {
    const { queue, world } = setup();
    world.failWith = (c) => c.entityId === '203' ? new Fail(503, 'Try later') : null;
    queue.add(room('203', 'dirty', 'cleaning'));
    queue.add(room('110', 'dirty', 'cleaning'));
    for (let i = 0; i < 4; i++) await queue.flush();
    assert.deepEqual(world.sent, []);
    assert.equal(queue.list()[0].conflict, null);
    await queue.flush();
    assert.equal(queue.list()[0].conflict?.kind, 'rejected');
    assert.deepEqual(world.sent, ['110:cleaning']);
  });

  it('undo removes a change that has not left the phone', async () => {
    const { queue, world } = setup();
    world.online = false;
    const a = queue.add(room('203', 'dirty', 'cleaning')); await queue.flush();
    assert.equal(queue.cancel(a.id), true);
    assert.equal(queue.cancel(a.id), false);
    world.online = true;
    await queue.flush();
    assert.deepEqual(world.sent, []);
  });

  it('never sends one person\'s changes as another on a shared phone', async () => {
    const { queue, world } = setup();
    world.online = false;
    queue.add(room('203', 'dirty', 'cleaning')); await queue.flush();
    world.online = true;
    queue.setUser('u2');
    await queue.flush();
    assert.deepEqual(world.sent, []);
    assert.equal(queue.list().length, 0);
    queue.setUser('u1');
    await queue.flush();
    assert.deepEqual(world.sent, ['203:cleaning']);
  });

  it('overlapping flushes never send a change twice', async () => {
    const { queue, world } = setup();
    queue.add(room('203', 'dirty', 'cleaning'));
    const one = queue.flush();
    queue.add(room('203', 'cleaning', 'clean'));
    await Promise.all([one, queue.flush(), queue.flush()]);
    assert.deepEqual(world.sent, ['203:cleaning', '203:clean']);
  });
});
