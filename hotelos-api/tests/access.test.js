'use strict';
/** Who may see what: hotels, roles, guests, tokens, keys. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { boot, sleep } = require('./helpers');
const { loadConfig } = require('../src/config');
const { createOrg } = require('../src/cli/create-org');
const { addDays, plusMinutes } = require('../src/lib/time');

let app; let ctx; let admin; let manager; let staff; let guest; let rival; let rivalProperty; let other;
before(async () => {
  app = await boot(); ctx = app.ctx;
  [admin, manager, staff, guest] = await Promise.all(['admin', 'manager', 'staff', 'guest'].map(async (w) => app.client((await app.as(w)).token)));
  // A second organisation in the same database.
  const made = await createOrg(ctx, { org: 'Rival Hotels', property: 'Rival One', city: 'Leeds', currency: 'EUR', timezone: 'Europe/Paris', adminName: 'Rita', adminEmail: 'rita@rival.example' });
  rivalProperty = made.propertyId;
  ctx.db.run('UPDATE users SET must_change_password = 0 WHERE email = ?', made.email);
  rival = app.client((await app.request('POST', '/api/auth/login', { body: { email: made.email, password: made.temporaryPassword } })).data.token);
  const stay = ctx.db.get("SELECT s.booking_ref, g.last_name, s.id FROM stays s JOIN guests g ON g.id = s.guest_id WHERE s.property_id = 'prp_london' AND s.status = 'in_house' AND s.id != 'sty_demo_james' LIMIT 1");
  other = { id: stay.id, api: app.client((await app.request('POST', '/api/auth/guest', { body: { bookingRef: stay.booking_ref, lastName: stay.last_name } })).data.token) };
});
after(() => app.close());

test('nothing private answers without signing in', async () => {
  const pub = app.client();
  for (const p of ['/me', '/overview', '/rooms', '/tasks', '/guests', '/inbox', '/insights', '/revenue', '/portfolio', '/team', '/audit', '/integrations/keys', '/guest/stay', '/guest/folio', '/demo/simulation', '/nothing-here']) {
    const r = await pub.get(p); assert.equal(r.status, 401, p); assert.equal(typeof r.data.error.message, 'string');
  }
  assert.equal((await app.client('rubbish').get('/me')).status, 401);
});

test('staff cannot reach another hotel', async () => {
  for (const p of ['/overview', '/rooms', '/tasks', '/guests', '/inbox', '/staff', '/activity', '/handover', '/suggestions', '/notifications']) assert.equal((await staff.get(`${p}?propertyId=prp_bath`)).status, 403, p);
  assert.equal((await manager.get('/insights?propertyId=prp_edinburgh')).status, 403);
  assert.equal((await manager.get('/insights?propertyId=prp_bath')).status, 200);
  assert.equal((await rival.get('/rooms?propertyId=prp_london')).status, 403);
  assert.equal((await admin.get(`/rooms?propertyId=${rivalProperty}`)).status, 403);
});

test('an id from another hotel is not found, for reads and writes', async () => {
  const one = (sql) => ctx.db.get(sql).id;
  const bath = {
    room: one("SELECT id FROM rooms WHERE property_id = 'prp_bath'"), task: one("SELECT id FROM tasks WHERE property_id = 'prp_bath' AND status IN ('open','assigned','in_progress')"), guest: one("SELECT id FROM guests WHERE property_id = 'prp_bath'"),
    stay: one("SELECT id FROM stays WHERE property_id = 'prp_bath' AND status = 'in_house'"), handover: one("SELECT id FROM handovers WHERE property_id = 'prp_bath'"), review: one("SELECT id FROM reviews WHERE property_id = 'prp_bath'"),
  };
  await manager.get('/revenue?propertyId=prp_bath');
  const rate = one("SELECT id FROM rate_suggestions WHERE property_id = 'prp_bath'");
  const before = JSON.stringify(ctx.db.get('SELECT * FROM tasks WHERE id = ?', bath.task));
  const calls = [
    staff.get(`/rooms/${bath.room}`), staff.patch(`/rooms/${bath.room}`, { housekeeping: 'dirty' }), staff.get(`/tasks/${bath.task}`), staff.patch(`/tasks/${bath.task}`, { status: 'done' }), staff.post(`/tasks/${bath.task}/notes`, { text: 'x' }),
    staff.get(`/guests/${bath.guest}`), staff.patch(`/guests/${bath.guest}`, { vip: true }), staff.post(`/stays/${bath.stay}/check-out`, { force: true }), staff.get(`/inbox/${bath.stay}`), staff.post(`/inbox/${bath.stay}`, { text: 'x' }), staff.post(`/handover/${bath.handover}/acknowledge`),
    staff.post('/tasks', { title: 'x', department: 'spa', roomId: bath.room }), staff.post('/tasks', { title: 'x', department: 'spa', guestId: bath.guest }), staff.post('/emergency', { roomId: bath.room, details: 'x' }),
    manager.post(`/reviews/${bath.review}/respond`, { response: 'x' }), manager.post(`/revenue/suggestions/${rate}/accept`), rival.get('/guests/gst_demo_james'), rival.get('/guests/gst_demo_james/export'), rival.del('/guests/gst_demo_james/personal-data'), rival.patch('/properties/prp_london', { name: 'Mine' }), rival.patch('/team/usr_demo_manager', { active: false }),
  ];
  for (const [i, r] of (await Promise.all(calls)).entries()) assert.equal(r.status, 404, `call ${i}: ${JSON.stringify(r.data)}`);
  assert.equal(JSON.stringify(ctx.db.get('SELECT * FROM tasks WHERE id = ?', bath.task)), before);
  // People from elsewhere cannot be given work here.
  const bathStaff = one("SELECT u.id FROM users u JOIN user_properties p ON p.user_id = u.id WHERE p.property_id = 'prp_bath' AND u.role = 'staff'");
  assert.equal((await staff.post('/tasks', { title: 'x', department: 'spa', assigneeId: bathStaff })).status, 422);
  assert.equal((await rival.post('/integrations/keys', { name: 'x', propertyId: 'prp_london' })).status, 404);
  assert.equal((await rival.post('/integrations/import', { propertyId: 'prp_london', kind: 'rooms', csv: 'number\n1', dryRun: false })).status, 404);
  assert.equal((await rival.post('/team', { name: 'x', email: 'x@y.example', role: 'staff', department: 'spa', propertyIds: ['prp_london'] })).status, 422);
  assert.ok((await rival.get('/team')).data.every((u) => u.email.endsWith('rival.example')));
  assert.ok((await rival.get('/audit')).data.every((a) => a.actor !== 'Tom Whitfield'));
});

test('roles stop at their limits', async () => {
  for (const p of ['/insights', '/revenue', '/reviews', '/audit', '/team', '/portfolio', '/integrations/keys', '/guests/gst_demo_james/export']) assert.equal((await staff.get(p)).status, 403, `staff ${p}`);
  for (const p of ['/portfolio', '/integrations/keys', '/guests/gst_demo_james/export', '/demo/simulation']) assert.equal((await manager.get(p)).status, 403, `manager ${p}`);
  for (const [m, p] of [['post', '/team'], ['patch', '/properties/prp_london'], ['post', '/integrations/import'], ['post', '/demo/reset'], ['del', '/guests/gst_demo_james/personal-data']]) assert.equal((await manager[m](p, {})).status, 403, p);
  for (const p of ['/overview', '/rooms', '/tasks', '/guests', '/inbox', '/insights', '/team', '/staff']) assert.equal((await guest.get(p)).status, 403, `guest ${p}`);
  for (const c of [staff, manager, admin]) assert.equal((await c.get('/guest/stay')).status, 403);
});

test('guests only ever see their own stay', async () => {
  const mine = (await guest.get('/guest/requests')).data.map((t) => t.id);
  const theirs = (await other.api.post('/guest/requests', { kind: 'towels' })).data;
  assert.ok(!mine.includes(theirs.id));
  assert.ok(!(await guest.get('/guest/requests')).data.some((t) => t.id === theirs.id));
  await other.api.post('/guest/messages', { text: 'Is the bar open late?' });
  assert.ok(!(await guest.get('/guest/messages')).data.some((m) => m.text === 'Is the bar open late?'));
  const offer = (await other.api.get('/guest/offers')).data[0];
  assert.equal((await guest.post(`/guest/offers/${offer.id}/accept`)).status, 404);
});

test('guests never see internal notes or staff edits', async () => {
  const t = (await guest.post('/guest/requests', { kind: 'towels', details: 'Two please' })).data;
  await staff.patch(`/tasks/${t.id}`, { title: 'Towels again, difficult guest', description: 'Guest was rude to Ben', assigneeId: 'usr_demo_staff' });
  await staff.post(`/tasks/${t.id}/notes`, { text: 'Third time today, sigh' });
  const seen = (await guest.get('/guest/requests')).data.find((x) => x.id === t.id);
  assert.equal(seen.title, 'Fresh towels'); assert.equal(seen.description, 'Two please'); assert.equal(seen.assignee.name, 'Maria');
  assert.doesNotMatch(JSON.stringify(seen), /rude|sigh|difficult|Santos/);
  // Work about the guest that they did not ask for stays internal.
  await staff.post('/tasks', { title: 'Watch this guest', department: 'security', guestId: 'gst_demo_james' });
  assert.ok(!(await guest.get('/guest/requests')).data.some((x) => /Watch/.test(x.title)));
});

test('live sockets follow the same rules', async () => {
  const [london, bath, mine, theirs] = await Promise.all([app.socket(staff.token), app.socket(admin.token, 'prp_bath'), app.socket(guest.token), app.socket(other.api.token)]);
  for (const s of [london, bath, mine, theirs]) assert.ok(await s.waitFor((e) => e.type === 'ready'));
  const task = (await guest.post('/guest/requests', { kind: 'luggage' })).data;
  assert.ok(await london.waitFor((e) => e.type === 'task.created' && e.task.id === task.id));
  assert.ok(await mine.waitFor((e) => e.type === 'task.created' && e.task.id === task.id));
  const secret = (await staff.post('/tasks', { title: 'Internal only', department: 'security', guestId: 'gst_demo_james' })).data;
  await staff.post('/inbox/sty_demo_james', { text: 'Hello from the desk' });
  assert.ok(await mine.waitFor((e) => e.type === 'message.created' && e.message.author === 'staff'));
  await sleep(60);
  assert.deepEqual(bath.events, [{ type: 'ready' }]); assert.deepEqual(theirs.events, [{ type: 'ready' }]);
  assert.ok(!mine.events.some((e) => e.task?.id === secret.id));
  assert.ok(mine.events.every((e) => ['ready', 'task.created', 'task.updated', 'message.created'].includes(e.type)));
  const refused = await app.socket(staff.token, 'prp_bath'); assert.equal(await refused.closed, 4403);
  const bad = await app.socket('nope'); assert.equal(await bad.closed, 4401);
  const wrong = await app.socket(null, null, { type: 'hello' }); assert.equal(await wrong.closed, 4401);
  for (const s of [london, bath, mine, theirs]) s.ws.close();
});

test('changing a password signs out every other device', async () => {
  const { member, temporaryPassword } = (await admin.post('/team', { name: 'Pat Lee', email: 'pat.lee@aldermoor.example', role: 'staff', department: 'spa', propertyIds: ['prp_london'] })).data;
  assert.equal(member.mustChangePassword, true);
  const signIn = (password) => app.request('POST', '/api/auth/login', { body: { email: 'pat.lee@aldermoor.example', password } });
  const [here, there] = [app.client((await signIn(temporaryPassword)).data.token), app.client((await signIn(temporaryPassword)).data.token)];
  ctx.db.run('UPDATE users SET must_change_password = 0 WHERE id = ?', member.id);
  const socket = await app.socket(there.token); await socket.waitFor((e) => e.type === 'ready');
  assert.equal((await here.post('/me/password', { currentPassword: 'wrong', newPassword: 'a-much-better-one' })).data.error.code, 'wrong_password');
  assert.equal((await here.post('/me/password', { currentPassword: temporaryPassword, newPassword: 'short' })).status, 422);
  assert.equal((await here.post('/me/password', { currentPassword: temporaryPassword, newPassword: 'a-much-better-one' })).status, 204);
  assert.equal((await here.get('/me')).data.user.mustChangePassword, false);
  assert.equal((await there.get('/me')).status, 401); assert.equal(await socket.closed, 4401);
  assert.equal((await signIn(temporaryPassword)).status, 401);
  await admin.patch(`/team/${member.id}`, { active: false });
  assert.equal((await here.get('/me')).status, 401); assert.equal((await signIn('a-much-better-one')).status, 401);
  await admin.patch(`/team/${member.id}`, { active: true });
  assert.equal((await here.get('/me')).status, 401, 'an old token stays dead after the account comes back');
});

test('an admin can reset a password, for their own people only', async () => {
  const { member, temporaryPassword } = (await admin.post('/team', { name: 'Kim Roe', email: 'kim.roe@aldermoor.example', role: 'staff', department: 'spa', propertyIds: ['prp_london'] })).data;
  const signIn = (password) => app.request('POST', '/api/auth/login', { body: { email: 'kim.roe@aldermoor.example', password } });
  const kim = app.client((await signIn(temporaryPassword)).data.token); await kim.post('/me/password', { currentPassword: temporaryPassword, newPassword: 'kims-own-choice-1' });
  const path = `/team/${member.id}/reset-password`;
  assert.equal((await manager.post(path)).status, 403); assert.equal((await rival.post(path)).status, 404); assert.equal((await kim.get('/me')).status, 200);
  const r = await admin.post(path); assert.equal(r.status, 200); assert.deepEqual(Object.keys(r.data), ['temporaryPassword']);
  assert.equal((await kim.get('/me')).status, 401); assert.equal((await signIn('kims-own-choice-1')).status, 401); assert.equal((await signIn(r.data.temporaryPassword)).data.user.mustChangePassword, true);
  assert.equal((await admin.get('/audit')).data[0].action, 'password.reset'); assert.ok(!JSON.stringify((await admin.get('/audit')).data).includes(r.data.temporaryPassword));
  assert.equal((await admin.post('/team/usr_demo_admin/reset-password')).status, 409); assert.equal((await admin.post('/team/usr_demo_staff/reset-password')).status, 403);
});

test('admins cannot lock themselves out, and demo logins are protected', async () => {
  const me = (await rival.get('/me')).data.user;
  assert.equal((await rival.patch(`/team/${me.id}`, { active: false })).status, 409);
  assert.equal((await rival.patch(`/team/${me.id}`, { role: 'staff' })).status, 409);
  assert.equal((await admin.patch('/team/usr_demo_staff', { active: false })).status, 403);
  assert.equal((await staff.post('/me/password', { currentPassword: 'staff123', newPassword: 'something-else-1' })).status, 403);
});

test('forged, expired and wrong-kind tokens fail', async () => {
  const good = jwt.decode(staff.token);
  const sign = (claims, secret = app.ctx.config.jwtSecret, o = {}) => jwt.sign(claims, secret, o);
  for (const token of [sign(good, 'another-secret-another-secret-12345'), sign({ ...good, exp: 1 }), jwt.sign({ sub: good.sub, kind: 'staff', tv: 1 }, null, { algorithm: 'none' }), sign({ sub: good.sub, kind: 'root' }), sign({ sub: 'usr_none', kind: 'staff', tv: 1 })]) assert.equal((await app.client(token).get('/me')).status, 401);
});

test('guest access ends a day after checkout', async () => {
  const property = ctx.people.getProperty('prp_london'); const today = ctx.rooms.today(property);
  const make = (ref, out) => ctx.stays.upsert(property, { bookingRef: ref, firstName: 'Ola', lastName: 'Nord', checkIn: addDays(out, -2), checkOut: out, status: 'departed' });
  make('END-1', addDays(today, -1)); make('END-2', addDays(today, -2));
  const signIn = (bookingRef) => app.request('POST', '/api/auth/guest', { body: { bookingRef, lastName: 'nord' } });
  const yes = await signIn('end-1'); assert.equal(yes.status, 200);
  assert.ok(jwt.decode(yes.data.token).exp * 1000 <= Date.now() + 86_400_000);
  assert.equal((await signIn('END-2')).status, 401);
  const live = app.client(yes.data.token); assert.equal((await live.get('/guest/stay')).status, 200);
  ctx.db.run("UPDATE stays SET check_in = ?, check_out = ? WHERE booking_ref = 'END-1'", addDays(today, -9), addDays(today, -7));
  assert.equal((await live.get('/guest/stay')).status, 401, 'moving the dates closes an open session');
  assert.equal((await app.request('POST', '/api/auth/guest', { body: { bookingRef: 'BK-1000', lastName: 'Smith' } })).status, 401);
});

test('demo accounts are dead when demo mode is off', async () => {
  const file = `/tmp/hotelos-test-${process.pid}.db`; const fs = require('node:fs');
  try {
    const demo = await boot({ DATABASE_FILE: file }, {}, { demoHistoryDays: 12 }); const { token } = await demo.as('admin'); const g = await demo.as('guest'); await demo.close();
    const real = await boot({ DATABASE_FILE: file, DEMO_MODE: 'false' });
    const pub = real.client();
    assert.equal((await pub.post('/auth/login', { email: 'admin@hotelos.app', password: 'admin123' })).status, 401);
    assert.equal((await pub.post('/auth/guest', { bookingRef: 'BK-1000', lastName: 'Harrington' })).status, 401);
    assert.equal((await pub.post('/auth/demo', { as: 'admin' })).status, 404);
    assert.equal((await real.client(token).get('/me')).status, 401); assert.equal((await real.client(g.token).get('/guest/stay')).status, 401);
    await real.close();
  } finally { for (const s of ['', '-wal', '-shm']) fs.rmSync(file + s, { force: true }); }
});

test('limits: sign-in per account and per address, leads, people not addresses', async () => {
  const limited = await boot({}, {}, { rateLimits: true, demoHistoryDays: 12 });
  const login = (email, password) => limited.request('POST', '/api/auth/login', { body: { email, password } });
  for (let i = 0; i < 10; i += 1) assert.equal((await login('manager@hotelos.app', 'nope')).status, 401);
  const blocked = await login('manager@hotelos.app', 'manager123'); assert.equal(blocked.status, 429); assert.ok(Number(blocked.headers.get('retry-after')) > 0);
  assert.equal((await login('admin@hotelos.app', 'admin123')).status, 200, 'other people at the same address still get in');
  for (let i = 0; i < 30; i += 1) await login(`nobody${i}@example.com`, 'nope');
  assert.equal((await login('demo@hotelos.app', 'staff123')).status, 429, 'one address cannot guess forever');
  const lead = (extra) => limited.request('POST', '/api/leads', { body: { name: 'A', email: 'a@example.com', company: 'C', ...extra } });
  assert.equal((await lead({ website: 'http://spam.example' })).status, 201); assert.equal(limited.ctx.db.get('SELECT COUNT(*) AS n FROM leads').n, 0);
  for (let i = 0; i < 5; i += 1) assert.equal((await lead()).status, 201);
  assert.equal((await lead()).status, 429);
  const { token } = await limited.as('staff');
  const many = await Promise.all(Array.from({ length: 320 }, () => limited.request('GET', '/api/me', { token })));
  assert.ok(many.every((r) => r.status === 200), 'a busy dashboard is not limited by its address');
  await limited.close();
});

test('settings refuse to start unsafely', () => {
  const env = { JWT_SECRET: 'x'.repeat(32) };
  assert.throws(() => loadConfig({}), /JWT_SECRET/); assert.throws(() => loadConfig({ JWT_SECRET: 'x'.repeat(31), NODE_ENV: 'development' }), /JWT_SECRET/);
  assert.throws(() => loadConfig({ ...env, STRIPE_SECRET_KEY: 'sk_test_1' }), /STRIPE_WEBHOOK_SECRET/); assert.throws(() => loadConfig({ ...env, PUBLIC_WEB_URL: 'javascript:alert(1)' }), /PUBLIC_WEB_URL/);
  assert.equal(loadConfig(env).demoMode, false); assert.equal(loadConfig(env).trustProxy, false); assert.equal(loadConfig({ ...env, TRUST_PROXY: '1' }).trustProxy, 1);
});

test('browsers from other sites are only let in from the list', async () => {
  const a = await boot({ CORS_ORIGINS: 'https://app.example.com' }, {}, { demoHistoryDays: 12 });
  const from = async (origin) => (await a.request('GET', '/api/health', { headers: { Origin: origin } })).headers.get('access-control-allow-origin');
  assert.equal(await from('https://app.example.com'), 'https://app.example.com'); assert.equal(await from('https://evil.example'), null);
  await a.close();
});

test('odd input is refused politely', async () => {
  const bad = await app.request('POST', '/api/tasks', { token: staff.token, headers: { 'Content-Type': 'application/json' }, raw: '{oops' });
  assert.equal(bad.status, 400); assert.equal(bad.data.error.code, 'bad_request');
  assert.equal((await app.request('POST', '/api/tasks', { token: staff.token, body: { title: 'x'.repeat(120_000), department: 'spa' } })).status, 413);
  for (const b of [{}, { title: 'x' }, { title: 'x', department: 'nope' }, { title: 5, department: 'spa' }, { title: 'x', department: 'spa', priority: 'urgent' }, { title: 'x', department: 'spa', dueAt: 'soon' }, []]) assert.equal((await staff.post('/tasks', b)).status, 422, JSON.stringify(b));
  assert.equal((await staff.get('/tasks?status=weird')).status, 400); assert.equal((await staff.get('/tasks?status=done&status=all')).status, 400); assert.equal((await manager.get('/insights?days=12')).status, 400);
  assert.equal((await staff.get("/tasks?status=all&q=%25'%20OR%201=1--")).data.length, 0);
  const past = (await guest.post('/guest/requests', { kind: 'taxi', preferredTime: plusMinutes(new Date(), -90) })); assert.equal(past.status, 422);
  assert.equal((await guest.post('/guest/requests', { kind: 'wake_up' })).status, 422);
});
