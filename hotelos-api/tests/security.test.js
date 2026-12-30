'use strict';
/** Money that must agree, and attacks that must fail. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { WebSocket } = require('ws');
const { boot, sleep } = require('./helpers');
const { check } = require('./shapes');
const { createOrg } = require('../src/cli/create-org');
const { writeHandover } = require('../src/ai/handoverWriter');
const { addDays, localDate, plusMinutes } = require('../src/lib/time');

let app; let ctx; let admin; let manager; let staff; let desk; let property; let today; let n = 0;
const small = { demoHistoryDays: 12 };
const deskClient = async (a) => { a.ctx.db.run("UPDATE users SET department = 'front_desk' WHERE id = 'usr_demo_staff'"); return a.client((await a.as('staff')).token); };
before(async () => {
  app = await boot({}, {}, small); ctx = app.ctx; property = ctx.people.getProperty('prp_london'); today = ctx.rooms.today(property);
  [admin, manager, staff] = await Promise.all(['admin', 'manager', 'staff'].map(async (w) => app.client((await app.as(w)).token)));
  const { member, temporaryPassword } = (await admin.post('/team', { name: 'Dee Clerk', email: 'dee@aldermoor.example', role: 'staff', department: 'front_desk', propertyIds: ['prp_london'] })).data;
  const sign = async (password) => app.client((await app.request('POST', '/api/auth/login', { body: { email: member.email, password } })).data.token);
  desk = await sign(temporaryPassword); assert.equal((await desk.post('/me/password', { currentPassword: temporaryPassword, newPassword: 'long-enough-1' })).status, 204);
});
after(() => app.close());

/** Someone in house since yesterday, booked for four more nights at 100.00. */
async function inHouse(a = app, { from = -1, nights = 5 } = {}) {
  const p = a.ctx.people.getProperty('prp_london'); const t = a.ctx.rooms.today(p); n += 1; const number = `9${String(n).padStart(2, '0')}`;
  a.ctx.db.insert('rooms', { id: `rm_x${n}`, property_id: p.id, number, floor: 9, type: 'standard', rate_minor: 10000 });
  const { stay } = a.ctx.stays.upsert(p, { bookingRef: `SEC-${n}`, firstName: 'Quill', lastName: `Zephyrine${n}`, checkIn: addDays(t, from), checkOut: addDays(t, from + nights), rateMinor: 10000, status: 'in_house', roomNumber: number });
  const guest = a.client((await a.request('POST', '/api/auth/guest', { body: { bookingRef: `SEC-${n}`, lastName: `Zephyrine${n}` } })).data.token);
  return { id: stay.id, guestId: stay.guestId, roomId: `rm_x${n}`, ref: `SEC-${n}`, guest };
}
const row = (id, a = app) => a.ctx.db.get('SELECT * FROM stays WHERE id = ?', id);

test('leaving early: one amount in the 409, the folio, the stay and at the desk', async () => {
  const s = await inHouse();
  assert.equal((await s.guest.get('/guest/folio')).data.balanceMinor, 50000);
  const refused = await s.guest.post('/guest/checkout'); assert.equal(refused.data.error.code, 'balance_due'); assert.match(refused.data.error.message, /£100\.00/);
  const folio = check((await s.guest.get('/guest/folio')).data, 'Folio');
  assert.equal(folio.balanceMinor, 10000); assert.equal(folio.lines.reduce((a, l) => a + l.amountMinor, 0), 10000, 'the lines add up to the balance');
  assert.equal((await s.guest.get('/guest/stay')).data.stay.balanceMinor, 10000); assert.equal((await desk.get(`/stays/${s.id}/folio`)).data.balanceMinor, 10000);
  assert.equal(row(s.id).check_out, addDays(today, 4), 'the booking itself has not changed'); assert.equal(row(s.id).status, 'in_house');
  assert.equal((await desk.post(`/stays/${s.id}/payments`, { amountMinor: 50000, method: 'card' })).status, 409, 'the full amount is no longer due');
  assert.equal((await desk.post(`/stays/${s.id}/payments`, { amountMinor: 10000, method: 'card' })).status, 201);
  const done = await s.guest.post('/guest/checkout'); assert.equal(done.status, 200); assert.equal(done.data.folio.balanceMinor, 0); assert.equal(done.data.stay.checkOut, today); assert.equal(done.data.stay.balanceMinor, 0);
});

test('leaving early lapses at midnight, and when the booking dates change', async () => {
  const s = await inHouse(); const balance = async () => [(await s.guest.get('/guest/folio')).data.balanceMinor, (await s.guest.get('/guest/stay')).data.stay.balanceMinor];
  await s.guest.post('/guest/checkout'); assert.deepEqual(await balance(), [10000, 10000]);
  ctx.db.run('UPDATE stays SET leaving_until = ? WHERE id = ?', plusMinutes(new Date(), -1), s.id); assert.deepEqual(await balance(), [50000, 50000]);
  await s.guest.post('/guest/checkout'); ctx.stays.upsert(property, { bookingRef: s.ref, checkOut: addDays(today, 5) }); assert.deepEqual(await balance(), [60000, 60000]);
});

test('the first night always stands, and a normal check-out changes nothing', async () => {
  const s = await inHouse(app, { from: 0, nights: 3 }); assert.match((await s.guest.post('/guest/checkout')).data.error.message, /£100\.00/); assert.equal((await s.guest.get('/guest/folio')).data.balanceMinor, 10000);
  const last = await inHouse(app, { from: -2, nights: 2 }); assert.match((await last.guest.post('/guest/checkout')).data.error.message, /£200\.00/); assert.equal((await last.guest.get('/guest/folio')).data.balanceMinor, 20000);
});

test('desk payments: who, how much, and what is written down', async () => {
  const s = await inHouse(); const path = `/stays/${s.id}/payments`;
  assert.equal((await staff.post(path, { amountMinor: 100, method: 'cash' })).status, 403, 'housekeeping does not take money'); assert.equal((await s.guest.post(path, { amountMinor: 100, method: 'cash' })).status, 403);
  for (const b of [{}, { amountMinor: 0, method: 'cash' }, { amountMinor: -5, method: 'cash' }, { amountMinor: 1.5, method: 'cash' }, { amountMinor: 100, method: 'crypto' }, { amountMinor: 100 }]) assert.equal((await desk.post(path, b)).status, 422, JSON.stringify(b));
  const f = await desk.post(path, { amountMinor: 20000, method: 'cash', reference: 'R-77' }); assert.equal(f.status, 201); check(f.data, 'Folio'); assert.equal(f.data.balanceMinor, 30000); assert.equal(f.data.paidMinor, 20000);
  const both = await Promise.all([desk.post(path, { amountMinor: 30000, method: 'card' }), manager.post(path, { amountMinor: 30000, method: 'transfer' })]); assert.deepEqual(both.map((r) => r.status).sort(), [201, 409], 'the same balance cannot be paid twice');
  const entry = (await admin.get('/audit')).data.filter((a) => a.action === 'payment.recorded' && a.target === s.ref).at(-1); assert.match(entry.detail, /£200\.00.*R-77/);
  const bath = ctx.db.get("SELECT id FROM stays WHERE property_id = 'prp_bath' AND status = 'in_house'").id;
  assert.equal((await desk.get(`/stays/${bath}/folio`)).status, 404); assert.equal((await desk.post(`/stays/${bath}/payments`, { amountMinor: 1, method: 'cash' })).status, 404);
});

test('a temporary password opens nothing but the password page', async () => {
  const { member, temporaryPassword } = (await admin.post('/team', { name: 'New Admin', email: 'na@aldermoor.example', role: 'admin', propertyIds: [] })).data;
  const token = (await app.request('POST', '/api/auth/login', { body: { email: member.email, password: temporaryPassword } })).data.token; const c = app.client(token);
  for (const [m, p] of [['get', '/overview'], ['get', '/guests'], ['post', '/team'], ['post', '/me/push-token'], ['get', '/portfolio'], ['post', '/demo/reset']]) { const r = await c[m](p); assert.equal(r.status, 403, p); assert.equal(r.data.error.code, 'password_change_required', p); }
  assert.equal((await c.get('/me')).status, 200); const ws = await app.socket(token, 'prp_london'); assert.equal(await ws.closed, 4403);
  await c.post('/me/password', { currentPassword: temporaryPassword, newPassword: 'long-enough-2' }); assert.equal((await c.get('/overview')).status, 200);
});

test('handover wording for one minute', () => {
  const now = new Date(); const t = { status: 'open', priority: 'high', overdue: true, title: 'Fix a light', roomNumber: '1', dueAt: new Date(now - 60_000).toISOString() };
  const base = { shift: 'morning', now, tomorrowName: 'x', occupied: 1, total: 2, tasks: [t], arrivals: [], flags: [], doneThisShift: 1, medianMinutes: 1, rooms: { ready: 1, dirty: 0, cleaning: 0 }, suggestions: 0, unread: 0 };
  const text = writeHandover(base); assert.doesNotMatch(text, /\b1 minutes/); assert.match(text, /1 minute past its time/); assert.doesNotMatch(writeHandover({ ...base, medianMinutes: 0 }), /0 minutes/);
});

test('the simulation can be read, and stopping it does not stop the daily refresh', async () => {
  assert.deepEqual((await admin.get('/demo/simulation')).data, { running: false }); await admin.post('/demo/simulation', { running: true }); assert.deepEqual((await admin.get('/demo/simulation')).data, { running: true });
  await admin.post('/demo/simulation', { running: false }); assert.deepEqual((await admin.get('/demo/simulation')).data, { running: false }); assert.equal(ctx.demo.refreshing(), true);
});

// ------------------------------------------------------------------ Stripe
function fakeStripe() {
  const sessions = new Map(); const keys = new Map(); let i = 0;
  const s = {
    sessions, live: () => [...sessions.values()].filter((x) => x.status === 'open'), finish: (id, paid = true) => Object.assign(sessions.get(id), { status: 'complete', payment_status: paid ? 'paid' : 'unpaid' }),
    webhooks: { constructEvent: (raw) => JSON.parse(raw) },
    checkout: { sessions: {
      create: async (o, { idempotencyKey }) => { await sleep(5); const same = JSON.stringify(o); if (keys.has(idempotencyKey)) { const k = keys.get(idempotencyKey); if (k.same !== same) throw new Error('idempotency key reused'); return sessions.get(k.id); } i += 1; const x = { id: `cs_${i}`, url: `https://pay.example/${i}`, status: 'open', payment_status: 'unpaid', amount_total: o.line_items[0].price_data.unit_amount, currency: 'gbp' }; sessions.set(x.id, x); keys.set(idempotencyKey, { id: x.id, same }); return x; },
      expire: async (id) => { const x = sessions.get(id); if (x.status !== 'open') throw new Error('not open'); x.status = 'expired'; return x; }, retrieve: async (id) => ({ ...sessions.get(id) }),
    } },
  };
  return s;
}
async function withStripe(fn) {
  const stripe = fakeStripe(); const a = await boot({ STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec', PUBLIC_WEB_URL: 'https://stay.example.com' }, { stripe }, small);
  let e = 0; const hook = (session, type = 'checkout.session.completed') => { e += 1; return a.request('POST', '/api/stripe/webhook', { raw: JSON.stringify({ id: `evt_${e}`, type, data: { object: session } }), headers: { 'Stripe-Signature': 'x' } }); };
  try { await fn(a, stripe, hook); } finally { await a.close(); }
}

test('card payment follows the early check-out amount, and the old payment page is closed', () => withStripe(async (a, stripe) => {
  const s = await inHouse(a); await s.guest.post('/guest/folio/pay'); assert.equal(stripe.live()[0].amount_total, 50000);
  assert.match((await s.guest.post('/guest/checkout')).data.error.message, /£100\.00/); assert.equal(stripe.live().length, 0, 'the page for the full amount is dead');
  await s.guest.post('/guest/folio/pay'); assert.deepEqual(stripe.live().map((x) => x.amount_total), [10000]);
}));

test('a double tap on Pay makes one payment page', () => withStripe(async (a, stripe) => {
  const s = await inHouse(a); const r = await Promise.all([1, 2, 3].map(() => s.guest.post('/guest/folio/pay'))); assert.deepEqual(r.map((x) => x.status), [200, 200, 200]); assert.equal(new Set(r.map((x) => x.data.url)).size, 1); assert.equal(stripe.sessions.size, 1);
}));

test('paid online but the webhook is late: nobody pays twice', () => withStripe(async (a, stripe, hook) => {
  const s = await inHouse(a); await s.guest.post('/guest/folio/pay'); stripe.finish('cs_1');
  const clerk = await deskClient(a); assert.equal((await clerk.post(`/stays/${s.id}/payments`, { amountMinor: 50000, method: 'cash' })).status, 409);
  await hook(stripe.sessions.get('cs_1')); const f = (await s.guest.get('/guest/folio')).data; assert.equal(f.balanceMinor, 0); assert.equal(f.lines.filter((l) => l.category === 'payment').length, 1);
  const t = await inHouse(a); await t.guest.post('/guest/folio/pay'); stripe.finish('cs_2'); a.ctx.stays.addLine(row(t.id, a), { date: today, description: 'Bar', category: 'food', amountMinor: 700 });
  await t.guest.post('/guest/folio/pay'); assert.deepEqual(stripe.live().map((x) => x.amount_total), [700], 'only what is left');
}));

test('a payment the bank is still confirming is not asked for again, until it fails', () => withStripe(async (a, stripe, hook) => {
  const s = await inHouse(a); await s.guest.post('/guest/folio/pay'); stripe.finish('cs_1', false); a.ctx.db.run('UPDATE payments SET created_at = ?', plusMinutes(new Date(), -30));
  const r = await s.guest.post('/guest/folio/pay'); assert.equal(r.status, 409); assert.equal(r.data.error.code, 'payment_processing');
  await hook(stripe.sessions.get('cs_1'), 'checkout.session.async_payment_failed'); assert.equal((await s.guest.post('/guest/folio/pay')).data.status, 'redirect');
}));

test('taking money at the desk closes the online payment page', () => withStripe(async (a, stripe) => {
  const s = await inHouse(a); await s.guest.post('/guest/folio/pay'); const clerk = await deskClient(a);
  assert.equal((await clerk.post(`/stays/${s.id}/payments`, { amountMinor: 50000, method: 'cash' })).status, 201); assert.equal(stripe.live().length, 0);
}));

// ------------------------------------------------------------------ signing in
test('guesses sent all at once are still counted', async () => {
  const a = await boot({}, {}, { ...small, rateLimits: true }); const login = (email, password) => a.request('POST', '/api/auth/login', { body: { email, password } });
  const r = await Promise.all(Array.from({ length: 30 }, (_, i) => login('manager@hotelos.app', `guess${i}`))); assert.equal(r.filter((x) => x.status === 401).length, 10);
  await a.close();
});

test('a stranger cannot lock someone out, or shut out everyone on the same wifi', async () => {
  const a = await boot({ TRUST_PROXY: '1' }, {}, { ...small, rateLimits: true });
  const login = (ip, password) => a.request('POST', '/api/auth/login', { body: { email: 'manager@hotelos.app', password }, headers: { 'X-Forwarded-For': ip } });
  for (let i = 0; i < 12; i += 1) await login('203.0.113.9', 'nope');
  assert.equal((await login('203.0.113.9', 'manager123')).status, 429); assert.equal((await login('198.51.100.4', 'manager123')).status, 200);
  for (let i = 0; i < 11; i += 1) await login(`2001:db8:1:2::${i + 1}`, 'nope');
  assert.equal((await login('2001:db8:1:2:ffff::1', 'nope')).status, 429, 'one IPv6 network counts as one address');
  const { token } = await a.as('staff'); const { secret } = (await a.client((await a.as('admin')).token).post('/integrations/keys', { name: 'k', propertyId: 'prp_london' })).data;
  const bad = await Promise.all(Array.from({ length: 160 }, () => a.request('GET', '/api/me', { token: 'junk' }))); assert.ok(bad.some((r) => r.status === 429));
  assert.equal((await a.request('GET', '/api/me', { token })).status, 200);
  await Promise.all(Array.from({ length: 40 }, () => a.request('PATCH', '/api/v1/rooms/101', { body: {}, headers: { 'X-Api-Key': 'hos_bad' } }))); assert.equal((await a.request('PATCH', '/api/v1/rooms/101', { body: {}, headers: { 'X-Api-Key': secret } })).status, 200);
  await a.close();
});

test('visitors sharing a demo account do not use up each other\'s limits', async () => {
  const [one, two, g1, g2] = await Promise.all(['staff', 'staff', 'guest', 'guest'].map(async (w) => ctx.people.authenticate((await app.as(w)).token).key)); assert.notEqual(one, two); assert.notEqual(g1, g2);
});

test('the same reference and surname at two hotels never opens the wrong stay', async () => {
  const made = await createOrg(ctx, { org: 'Other Hotels', property: 'Other One', city: 'Leeds', currency: 'GBP', timezone: 'Europe/London', adminName: 'Ola', adminEmail: 'ola@other.example' });
  const other = ctx.people.getProperty(made.propertyId); const book = (p, out) => ctx.stays.upsert(p, { bookingRef: '1001', firstName: 'Sam', lastName: 'Smith', checkIn: addDays(out, -2), checkOut: out, status: 'booked' });
  book(property, addDays(today, 3)); const signIn = () => app.request('POST', '/api/auth/guest', { body: { bookingRef: '1001', lastName: 'Smith' } });
  assert.equal((await signIn()).data.stay.propertyId, 'prp_london'); book(other, addDays(today, 3));
  const r = await signIn(); assert.equal(r.status, 409); assert.equal(r.data.error.code, 'booking_not_unique'); assert.equal(r.data.token, undefined);
  ctx.stays.upsert(other, { bookingRef: '1001', checkIn: addDays(today, -9), checkOut: addDays(today, -7), status: 'departed' }); assert.equal((await signIn()).status, 200, 'an old stay is out of the way');
});

test('an admin reset wins over a password change already under way, and silences lost phones', async () => {
  const { member, temporaryPassword } = (await admin.post('/team', { name: 'Lost Phone', email: 'lost@aldermoor.example', role: 'staff', department: 'spa', propertyIds: ['prp_london'] })).data;
  const p = ctx.people.authenticate((await app.request('POST', '/api/auth/login', { body: { email: member.email, password: temporaryPassword } })).data.token);
  ctx.notify.saveToken(p, 'ExponentPushToken[lostphone12345]', 'ios'); const slow = ctx.people.changePassword(p, temporaryPassword, 'attackers-choice');
  ctx.db.run("UPDATE users SET password_hash = 'reset-by-admin', token_version = token_version + 1, kept_session = NULL WHERE id = ?", member.id); await assert.rejects(slow, { status: 401 });
  assert.equal(ctx.db.get('SELECT password_hash FROM users WHERE id = ?', member.id).password_hash, 'reset-by-admin');
  await admin.post(`/team/${member.id}/reset-password`); assert.equal(ctx.db.get('SELECT COUNT(*) AS n FROM push_tokens WHERE user_id = ?', member.id).n, 0);
});

test('people added to the demo cannot sign in once demo mode is off', async () => {
  const { member, temporaryPassword } = (await admin.post('/team', { name: 'Visitor', email: 'visitor@evil.example', role: 'admin' })).data;
  ctx.config.demoMode = false; try { assert.equal((await app.request('POST', '/api/auth/login', { body: { email: member.email, password: temporaryPassword } })).status, 401); } finally { ctx.config.demoMode = true; }
});

// ------------------------------------------------------------------ data
test('erasing a guest also clears what they wrote and what was written about their health', async () => {
  const s = await inHouse(); const name = ctx.stays.guestName(s.guestId); const words = 'SECRETILLNESS';
  ctx.db.run("UPDATE stays SET status = 'booked', check_in = ?, room_id = NULL WHERE id = ?", today, s.id); ctx.db.run('UPDATE guests SET accessibility = ?, vip = 1 WHERE id = ?', `Has ${words} (type 1), needs a fridge`, s.guestId);
  const h = (await staff.post('/handover', {})).data; assert.match(h.narrative, new RegExp(words));
  ctx.db.run("UPDATE stays SET status = 'in_house', room_id = ? WHERE id = ?", s.roomId, s.id);
  const key = (await admin.post('/integrations/keys', { name: 'Bridge', propertyId: 'prp_london' })).data.secret; const number = ctx.stays.row(s.id).room_number;
  await app.request('POST', '/api/v1/events', { headers: { 'X-Api-Key': key }, body: { roomNumber: number, text: `Guest with ${words} needs towels`, source: 'x' } });
  await s.guest.post('/guest/messages', { text: `Is ${words} something the chef knows about?` }); await s.guest.post('/guest/requests', { kind: 'other', details: `I am having a seizure ${words}` });
  const review = (await s.guest.post('/guest/review', { rating: 2, comment: 'Not great' })).data; await manager.post(`/reviews/${review.id}/respond`, { response: `Dear Quill, sorry. Dear ${name}` });
  ctx.log.activity('prp_london', { kind: 'staff', name: `${name}son` }, 'Someone else entirely');
  ctx.db.run("UPDATE stays SET status = 'departed' WHERE id = ?", s.id); assert.equal((await admin.del(`/guests/${s.guestId}/personal-data`)).status, 204);
  for (const { name: t } of ctx.db.all("SELECT name FROM sqlite_master WHERE type = 'table'")) { const all = JSON.stringify(ctx.db.all(`SELECT * FROM ${t}`)); assert.ok(!all.includes(words), `${t} still has health details`); assert.ok(!all.replaceAll(`${name}son`, '').includes(name), `${t} still has the name`); }
  assert.doesNotMatch(ctx.db.get('SELECT response FROM reviews WHERE id = ?', review.id).response, /Quill/); assert.ok(ctx.db.get('SELECT 1 FROM activity WHERE actor = ?', `${name}son`), 'other people keep their names');
});

test('two systems may use the same idempotency key', async () => {
  const keys = await Promise.all(['A', 'B'].map(async (name) => (await admin.post('/integrations/keys', { name, propertyId: 'prp_london' })).data.secret));
  const r = await Promise.all(keys.map((k, i) => app.request('POST', '/api/v1/events', { headers: { 'X-Api-Key': k, 'Idempotency-Key': '1' }, body: { roomNumber: '101', text: i ? 'Smoke in the corridor' : 'Towels please', source: 'x' } }))); assert.deepEqual(r.map((x) => x.status), [201, 201]);
});

test('hostile files and frames do not stall or stop the server', async () => {
  const started = Date.now(); const r = await admin.post('/integrations/import', { propertyId: 'prp_london', kind: 'reservations', dryRun: true, csv: `ref,last name,check in,check out,email\n1,X,${today},${addDays(today, 1)},a@${'.'.repeat(200_000)}@` });
  assert.equal(r.data.errors.length, 1); assert.ok(r.data.errors[0].message.length < 300); assert.ok(Date.now() - started < 2000, `${Date.now() - started} ms`);
  for (const frame of ['{', 'null', '[]', '1', '{"type":"auth","token":{}}', '{"type":"auth","token":"x","propertyId":{}}', 'x'.repeat(20_000)]) { const ws = new WebSocket(`${app.base.replace('http', 'ws')}/ws`); await once(ws, 'open'); const closed = once(ws, 'close'); ws.send(frame); assert.ok([4401, 1009].includes((await closed)[0]), frame.slice(0, 40)); }
  assert.equal((await app.request('GET', '/api/health')).status, 200);
  const both = await inHouse(); ctx.db.run("UPDATE stays SET status = 'departed' WHERE id = ?", both.id); const refs = ['RACE-1', 'RACE-2'].map((bookingRef) => ctx.stays.upsert(property, { bookingRef, firstName: 'A', lastName: 'B', checkIn: today, checkOut: addDays(today, 1) }).stay.id);
  assert.deepEqual((await Promise.all(refs.map((id) => desk.post(`/stays/${id}/check-in`, { roomId: both.roomId })))).map((x) => x.status).sort(), [200, 409], 'one room, one guest');
  assert.equal(localDate(new Date(), property.timezone), today);
});
