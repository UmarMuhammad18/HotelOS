'use strict';
/** Walks every endpoint in docs/CONTRACT.md and checks each response against types.ts. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, departedGuests } = require('./helpers');
const { check } = require('./shapes');

let app; let admin; let manager; let staff; let guest; let sessions;
const London = 'prp_london';
before(async () => {
  app = await boot();
  sessions = {}; for (const who of ['admin', 'manager', 'staff', 'guest']) sessions[who] = await app.as(who);
  [admin, manager, staff, guest] = ['admin', 'manager', 'staff', 'guest'].map((w) => app.client(sessions[w].token));
});
after(() => app.close());
const ok = (r, status = 200) => { assert.equal(r.status, status, JSON.stringify(r.data)); return r.data; };

test('public endpoints and sessions', async () => {
  const pub = app.client();
  const health = ok(await pub.get('/health'));
  assert.deepEqual(Object.keys(health), ['status', 'version', 'uptimeSeconds']);
  assert.deepEqual(check(ok(await pub.get('/config')), 'AppConfig'), { demoMode: true, paymentsEnabled: false, aiProvider: 'rules' });
  for (const [email, password, role] of [['admin@hotelos.app', 'admin123', 'admin'], ['Manager@HotelOS.app', 'manager123', 'manager'], ['demo@hotelos.app', 'staff123', 'staff']]) {
    const s = ok(await pub.post('/auth/login', { email, password }));
    assert.equal(s.user.role, role); check(s.user, 'User'); check(s.properties, 'Property[]');
  }
  const g = ok(await pub.post('/auth/guest', { bookingRef: 'bk-1000', lastName: 'HARRINGTON' }));
  check(g.user, 'User'); check(g.stay, 'Stay'); assert.equal(g.stay.status, 'in_house');
  assert.match(ok(await pub.post('/leads', { name: 'Ana', email: 'ana@example.com', company: 'Example Inns', rooms: 40 }), 201).id, /^led_/);
  for (const w of Object.keys(sessions)) { const me = ok(await app.client(sessions[w].token).get('/me')); check(me.user, 'User'); check(me.properties, 'Property[]'); if (w === 'guest') check(me.stay, 'Stay'); }
  assert.equal(sessions.admin.properties.length, 3);
});

test('session extras', async () => {
  const token = 'ExponentPushToken[abcdefghijklmnop123456]';
  ok(await staff.post('/me/push-token', { token, platform: 'ios' }), 204);
  ok(await staff.del('/me/push-token', { token }), 204);
});

test('operations', async () => {
  const o = check(ok(await staff.get('/overview')), 'Overview');
  const rooms = check(ok(await staff.get('/rooms')), 'Room[]');
  assert.equal(rooms.length, 48); assert.equal(rooms.filter((r) => r.occupied).length, o.occupancy.occupied);
  check(ok(await staff.get(`/rooms/${rooms[0].id}`)), 'Room & {tasks: Task[]}');
  check(ok(await staff.patch(`/rooms/${rooms[1].id}`, { note: 'Spare key at the desk' })), 'Room');
  for (const s of ['active', 'done', 'all']) check(ok(await staff.get(`/tasks?status=${s}`)), 'Task[]');
  const people = check(ok(await staff.get('/staff')), 'StaffMember[]');
  const t = check(ok(await staff.post('/tasks', { title: 'Fix lamp', department: 'maintenance', roomId: rooms[2].id }), 201), 'Task');
  assert.equal(t.status, 'open');
  const assigned = check(ok(await staff.patch(`/tasks/${t.id}`, { assigneeId: people[0].id })), 'Task');
  assert.equal(assigned.status, 'assigned');
  check(ok(await staff.post(`/tasks/${t.id}/notes`, { text: 'Needs a new bulb' }), 201), 'TaskEvent');
  const full = check(ok(await staff.get(`/tasks/${t.id}`)), 'Task & {events: TaskEvent[]}');
  assert.deepEqual(full.events.map((e) => e.kind), ['created', 'assigned', 'note']);
  for (const s of ['in_house', 'arriving', 'departed', 'all']) check(ok(await staff.get(`/guests?status=${s}`)), 'GuestSummary[]');
  const james = ok(await staff.get('/guests?q=Harrington'))[0];
  check(ok(await staff.get(`/guests/${james.id}`)), 'GuestDetail');
  check(ok(await staff.patch(`/guests/${james.id}`, { notes: 'Architect' })), 'GuestDetail');
  const threads = check(ok(await staff.get('/inbox')), 'Thread[]');
  const thread = ok(await staff.get(`/inbox/${threads[0].stayId}`)); check(thread.thread, 'Thread'); check(thread.messages, 'Message[]');
  assert.equal(thread.thread.unread, 0);
  check(ok(await staff.post(`/inbox/${threads[0].stayId}`, { text: 'On our way' }), 201), 'Message');
  const ideas = check(ok(await staff.get('/suggestions?status=pending')), 'Suggestion[]');
  assert.ok(ideas.length >= 2);
  const accepted = ok(await staff.post(`/suggestions/${ideas[0].id}/accept`)); check(accepted.suggestion, 'Suggestion'); check(accepted.task, 'Task');
  assert.equal(accepted.task.source, 'predicted');
  check(ok(await staff.post(`/suggestions/${ideas[1].id}/dismiss`)).suggestion, 'Suggestion');
  assert.equal((await staff.post(`/suggestions/${ideas[0].id}/accept`)).status, 409);
  const h = check(ok(await staff.post('/handover', { note: 'Quiet evening' }), 201), 'Handover');
  assert.equal(check(ok(await staff.post(`/handover/${h.id}/acknowledge`)), 'Handover').acknowledgedBy.length, 1);
  const all = check(ok(await staff.get('/handover')), 'Handover[]'); assert.equal(all[0].id, h.id); assert.ok(all.length <= 20);
  check(ok(await staff.get('/notifications')), 'Notification[]');
  ok(await staff.post('/notifications/read'), 204);
  assert.ok(ok(await staff.get('/notifications')).every((n) => n.read));
  check(ok(await staff.get('/activity?limit=50')), 'Activity[]');
  const answer = ok(await staff.post('/assistant', { text: 'which rooms are ready?' }));
  assert.deepEqual(Object.keys(answer).sort(), ['links', 'reply', 'tasks']);
  const e = check(ok(await staff.post('/emergency', { roomId: rooms[3].id, details: 'Guest has fallen' }), 201), 'Task'); assert.equal(e.priority, 'emergency');
});

test('check-in and check-out', async () => {
  const pub = app.ctx;
  const property = pub.people.getProperty(London);
  const today = pub.rooms.today(property);
  const { addDays } = require('../src/lib/time');
  const free = pub.rooms.list(property).find((r) => !r.occupied && !r.outOfOrder);
  pub.db.run("UPDATE rooms SET housekeeping = 'inspected' WHERE id = ?", free.id);
  const { stay } = pub.stays.upsert(property, { bookingRef: 'CK-1', firstName: 'Una', lastName: 'Test', checkIn: today, checkOut: addDays(today, 2) });
  const inside = check(ok(await staff.post(`/stays/${stay.id}/check-in`, { roomId: free.id })), 'Stay');
  assert.equal(inside.status, 'in_house'); assert.ok(inside.balanceMinor > 0);
  const due = await staff.post(`/stays/${stay.id}/check-out`); assert.equal(due.status, 409); assert.equal(due.data.error.code, 'balance_due');
  // Housekeeping may not wave through an unpaid bill, or read it. Managers may.
  assert.equal((await staff.post(`/stays/${stay.id}/check-out`, { force: true })).status, 403);
  assert.equal((await staff.get(`/stays/${stay.id}/folio`)).status, 403);
  const out = check(ok(await manager.post(`/stays/${stay.id}/check-out`, { force: true })), 'Stay'); assert.equal(out.status, 'departed');
  const room = ok(await staff.get(`/rooms/${free.id}`)); assert.equal(room.occupied, false); assert.equal(room.housekeeping, 'dirty');
  assert.ok(room.tasks.some((t) => /^Turn over/.test(t.title) && t.source === 'system'));
});

test('management', async () => {
  for (const d of [7, 30, 90]) { const i = check(ok(await manager.get(`/insights?days=${d}`)), 'Insights'); assert.equal(i.daily.length, d); }
  const r = check(ok(await manager.get('/revenue?days=30')), 'Revenue');
  assert.equal(r.bySource.reduce((a, b) => a + b.amountMinor, 0), r.revenueMinor);
  const pending = r.suggestions.filter((s) => s.status === 'pending'); assert.ok(pending.length > 1);
  assert.equal(check(ok(await manager.post(`/revenue/suggestions/${pending[0].id}/accept`)), 'RateSuggestion').status, 'accepted');
  assert.equal(ok(await manager.post(`/revenue/suggestions/${pending[1].id}/dismiss`)).status, 'dismissed');
  assert.equal(app.ctx.stays.rateFor(London, pending[0].roomType, pending[0].date), pending[0].suggestedMinor);
  const reviews = check(ok(await manager.get('/reviews?status=unanswered')), 'Review[]');
  assert.ok(ok(await manager.post(`/reviews/${reviews[0].id}/draft`)).draft.length > 40);
  assert.equal(check(ok(await manager.post(`/reviews/${reviews[0].id}/respond`, { response: 'Thank you' })), 'Review').response, 'Thank you');
  check(ok(await manager.get('/audit?limit=100')), 'AuditEntry[]');
  check(ok(await manager.get('/team')), 'TeamMember[]');
});

test('administration', async () => {
  check(ok(await admin.get('/portfolio?days=30')), 'Portfolio');
  const added = ok(await admin.post('/team', { name: 'New Person', email: 'new@example.com', role: 'staff', department: 'spa', propertyIds: [London] }), 201);
  check(added.member, 'TeamMember'); assert.ok(added.temporaryPassword.length >= 12);
  assert.equal(check(ok(await admin.patch(`/team/${added.member.id}`, { active: false })), 'TeamMember').active, false);
  assert.equal(check(ok(await admin.patch(`/properties/${London}`, { wifiPassword: 'new-pass' })), 'Property').wifiPassword, 'new-pass');
  const key = ok(await admin.post('/integrations/keys', { name: 'Front office system', propertyId: London }), 201);
  check(key, 'ApiKey & {secret: string}');
  check(ok(await admin.get('/integrations/keys')), 'ApiKey[]');
  const headers = { 'X-Api-Key': key.secret };
  const { addDays } = require('../src/lib/time'); const today = app.ctx.rooms.today(app.ctx.people.getProperty(London));
  const put = () => app.request('PUT', '/api/v1/reservations/PMS-77', { headers, body: { firstName: 'Ines', lastName: 'Duarte', checkIn: addDays(today, 40), checkOut: addDays(today, 42) } });
  check(ok(await put(), 201), 'Stay'); check(ok(await put()), 'Stay');
  check(ok(await app.request('PATCH', '/api/v1/rooms/101', { headers, body: { note: 'From the property system' } })), 'Room');
  check(ok(await app.request('POST', '/api/v1/events', { headers, body: { roomNumber: '101', text: 'Minibar fridge is not working', source: 'IPTV' } }), 201).task, 'Task');
  ok(await admin.del(`/integrations/keys/${key.id}`), 204);
  assert.equal((await app.request('PATCH', '/api/v1/rooms/101', { headers, body: {} })).status, 401);
  check(ok(await admin.post('/integrations/import', { propertyId: London, kind: 'rooms', csv: 'number,floor,type,rate\n701,7,suite,500', dryRun: true })), 'ImportResult');
  const [departed] = departedGuests(app.ctx);
  assert.equal(ok(await admin.get(`/guests/${departed}/export`)).guest.id, departed);
  ok(await admin.del(`/guests/${departed}/personal-data`), 204);
  assert.deepEqual(ok(await admin.get('/demo/simulation')), { running: false });
  assert.deepEqual(ok(await admin.post('/demo/simulation', { running: true })), { running: true });
  assert.deepEqual(ok(await admin.post('/demo/simulation', { running: false })), { running: false });
});

test('guest portal', async () => {
  check(ok(await guest.get('/guest/stay')), 'GuestHome');
  check(ok(await guest.get('/guest/requests')), 'Task[]');
  for (const kind of ['towels', 'cleaning', 'maintenance', 'room_service', 'luggage', 'taxi', 'late_checkout', 'other']) check(ok(await guest.post('/guest/requests', { kind, details: 'Please' }), 201), 'Task');
  const wake = check(ok(await guest.post('/guest/requests', { kind: 'wake_up', preferredTime: '06:45' }), 201), 'Task'); assert.match(wake.title, /06:45/); assert.ok(wake.dueAt);
  check(ok(await guest.get('/guest/messages')), 'Message[]');
  const sent = ok(await guest.post('/guest/messages', { text: 'Could we have two more towels please' }), 201);
  check(sent.messages, 'Message[]'); check(sent.task, 'Task'); assert.deepEqual(sent.messages.map((m) => m.author), ['guest', 'assistant']);
  check(ok(await guest.get('/guest/folio')), 'Folio');
  assert.deepEqual(ok(await guest.post('/guest/folio/pay')), { status: 'pay_at_desk' });
  const offers = check(ok(await guest.get('/guest/offers')), 'Offer[]');
  const before = ok(await guest.get('/guest/folio')).totalMinor;
  assert.equal(check(ok(await guest.post(`/guest/offers/${offers[0].id}/accept`)), 'Offer').status, 'accepted');
  ok(await guest.post(`/guest/offers/${offers[0].id}/accept`));
  assert.equal(ok(await guest.get('/guest/folio')).totalMinor, before + offers[0].priceMinor);
  const home = check(ok(await guest.patch('/guest/preferences', { preferences: { Pillow: 'firm' }, doNotDisturb: true, language: 'fr' })), 'GuestHome');
  assert.equal(home.doNotDisturb, true); assert.equal(home.guest.language, 'fr');
  assert.equal((await guest.post('/guest/checkout')).data.error.code, 'balance_due');
  check(ok(await guest.post('/guest/review', { rating: 5, comment: 'Lovely' }), 201), 'Review');
  assert.equal((await guest.post('/guest/review', { rating: 5, comment: 'Again' })).status, 409);
});

test('guest checkout works once the bill is clear', async () => {
  const { ctx } = app; const property = ctx.people.getProperty(London);
  const stay = ctx.stays.row('sty_demo_james');
  ctx.stays.addLine(stay, { date: stay.check_in, description: 'Card payment', category: 'payment', amountMinor: -ctx.stays.folio(stay.id, 'GBP').balanceMinor });
  const done = ok(await guest.post('/guest/checkout'));
  check(done.stay, 'Stay'); check(done.folio, 'Folio'); assert.equal(done.stay.status, 'departed');
  assert.equal(ctx.rooms.list(property).find((r) => r.number === '506').housekeeping, 'dirty');
});

test('demo reset brings everything back', async () => {
  ok(await admin.post('/demo/reset'));
  assert.equal(ok(await admin.get('/me')).user.role, 'admin');
  assert.equal(ok(await guest.get('/guest/stay')).stay.status, 'in_house');
});
