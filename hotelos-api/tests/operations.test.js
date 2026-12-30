'use strict';
/** Imports, payments, push, erasure, the demo, and serving the web app. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const Stripe = require('stripe');
const { boot, sleep, departedGuests } = require('./helpers');
const { check } = require('./shapes');
const { parseCsv } = require('../src/lib/csv');
const { predict } = require('../src/ai/predictor');
const { addDays, localDate, zoned, inWindow } = require('../src/lib/time');
const { openDatabase } = require('../src/db');

let app; let ctx; let admin; let staff; let guest; let property; let today;
before(async () => { app = await boot(); ctx = app.ctx; [admin, staff, guest] = await Promise.all(['admin', 'staff', 'guest'].map(async (w) => app.client((await app.as(w)).token))); property = ctx.people.getProperty('prp_london'); today = ctx.rooms.today(property); });
after(() => app.close());

test('the shape checker really notices differences', () => {
  assert.throws(() => check({ date: '2026-01-01' }, 'SeriesPoint'), /value: missing/); assert.throws(() => check({ date: 'x', value: 1, extra: 1 }, 'SeriesPoint'), /not in types/); assert.throws(() => check([{ date: 1, value: 1 }], 'SeriesPoint[]'), /expected string/);
});

test('dates and shift windows survive clock changes', () => {
  assert.equal(zoned('2026-03-29', '00:00', 'Europe/London').toISOString(), '2026-03-29T00:00:00.000Z'); assert.equal(zoned('2026-03-29', '12:00', 'Europe/London').toISOString(), '2026-03-29T11:00:00.000Z');
  assert.equal(zoned('2026-07-01', '00:00', 'Europe/London').toISOString(), '2026-06-30T23:00:00.000Z'); assert.equal(localDate('2026-06-30T23:30:00Z', 'Europe/London'), '2026-07-01');
  assert.ok(inWindow('23:00', '22:00', '07:00')); assert.ok(inWindow('06:59', '22:00', '07:00')); assert.ok(!inWindow('07:00', '22:00', '07:00'));
});

test('CSV reading', () => {
  assert.deepEqual(parseCsv('\uFEFFa,b\r\n"x, ""y""","line\nbreak"\r\n\r\n1,2'), [{ line: 1, fields: ['a', 'b'] }, { line: 2, fields: ['x, "y"', 'line\nbreak'] }, { line: 5, fields: ['1', '2'] }]);
  assert.deepEqual(parseCsv('a;b\n1;2').at(1).fields, ['1', '2']); assert.throws(() => parseCsv('a\n"open'), /never closed/);
});

test('importing rooms and reservations', async () => {
  const send = async (kind, csv, dryRun = false) => (await admin.post('/integrations/import', { propertyId: 'prp_london', kind, csv, dryRun }));
  const rooms = 'Room No,Level,Room Type,Nightly rate\n701,7,Suite,"£1,250.50"\n702,seven,standard,100\n701,7,suite,1\n703,7,castle,1\n101,1,standard,195';
  const dry = check((await send('rooms', rooms, true)).data, 'ImportResult');
  assert.deepEqual([dry.rows, dry.created, dry.updated, dry.dryRun], [5, 1, 1, true]); assert.deepEqual(dry.errors.map((e) => e.line), [3, 4, 5]);
  assert.equal(ctx.rooms.byNumber('prp_london', '701'), undefined, 'a dry run leaves nothing behind');
  const real = (await send('rooms', rooms)).data; assert.deepEqual({ ...real, dryRun: true }, dry); assert.equal(ctx.rooms.byNumber('prp_london', '701').rate_minor, 125050);
  const [a, b] = [addDays(today, 60), addDays(today, 63)];
  const uk = (d) => d.split('-').reverse().join('/');
  const csv = `Booking Reference,Guest Name,Arrival,Departure,Room,Email,VIP,Notes\nZ-1,"O'Neil, Tara",${uk(a)},${uk(b)},701,TARA@example.com,yes,"Late, by train"\nZ-2,Sam Reed,${a},${b},701,,,\nZ-3,Sam Reed,${b},${a},,,,\nZ-4,Sam Reed,31/02/2027,${b},,,,\nZ-5,Kit Moss,${a},${b},,nope,,`;
  const r = (await send('reservations', csv)).data; assert.equal(r.created, 1); assert.deepEqual(r.errors.map((e) => e.line), [3, 4, 5, 6]); assert.match(r.errors[0].message, /already taken/);
  const [g] = (await staff.get('/guests?status=all&q=Z-1')).data; assert.equal(g.name, "Tara O'Neil"); assert.equal(g.vip, true); assert.equal(g.stay.nights, 3);
  assert.equal((await send('reservations', csv)).data.updated, 1, 'importing again updates');
  assert.equal((await send('reservations', 'name,arrival\nx,y')).data.error.message.includes('Columns in this file'), true); assert.equal((await send('rooms', `number\n${'1\n'.repeat(5001)}`)).status, 422); assert.equal((await send('rooms', `number\n${'x'.repeat(1_600_000)}`)).status, 413);
});

test('machine access is idempotent', async () => {
  const key = (await admin.post('/integrations/keys', { name: 'Messaging', propertyId: 'prp_london' })).data;
  assert.ok(!JSON.stringify(ctx.db.all('SELECT * FROM api_keys')).includes(key.secret), 'the secret is not stored');
  const call = (method, p, body, headers = {}) => app.request(method, `/api/v1${p}`, { body, headers: { 'X-Api-Key': key.secret, ...headers } });
  const event = { roomNumber: '102', text: 'Guest says the shower is leaking', source: 'WhatsApp' };
  const [one, two] = [await call('POST', '/events', event), await call('POST', '/events', event)];
  assert.equal(one.status, 201); assert.equal(two.status, 200); assert.equal(two.data.task.id, one.data.task.id);
  const [three, four] = [await call('POST', '/events', { text: 'Bin is full in lobby', source: 'x' }, { 'Idempotency-Key': 'k1' }), await call('POST', '/events', { text: 'different', source: 'x' }, { 'Idempotency-Key': 'k1' })]; assert.deepEqual(three.data, four.data);
  assert.equal((await call('POST', '/events', { roomNumber: '103', text: 'Smoke detector is going off', source: 'Fire panel' })).data.task.priority, 'emergency');
  assert.equal((await call('POST', '/events', { roomNumber: '9999', text: 'x', source: 'x' })).status, 422); assert.equal((await app.request('POST', '/api/v1/events', { body: event, headers: { 'X-Api-Key': 'hos_wrong' } })).status, 401);
  assert.equal((await app.request('POST', '/api/v1/events', { body: event, token: admin.token })).status, 401, 'a staff session is not an API key');
  const stay = { firstName: 'Pia', lastName: 'Holm', checkIn: today, checkOut: addDays(today, 3), rateMinor: 20000 };
  const first = await call('PUT', '/reservations/P-9', stay); assert.equal(first.status, 201); const again = await call('PUT', '/reservations/P-9', stay); assert.equal(again.status, 200); assert.equal(again.data.id, first.data.id);
  const free = ctx.rooms.list(property).find((r) => !r.occupied && !r.arrivingToday && !r.outOfOrder && r.number !== '702');
  ctx.db.run('UPDATE stays SET room_id = NULL WHERE room_id = ? AND status = \'booked\'', free.id);
  const inside = (await call('PUT', '/reservations/P-9', { status: 'in_house', roomNumber: free.number })).data; assert.equal(inside.balanceMinor, 60000);
  const longer = (await call('PUT', '/reservations/P-9', { checkOut: addDays(today, 5) })).data; assert.equal(longer.balanceMinor, 100000); assert.equal(longer.nights, 5);
  assert.equal((await call('PUT', '/reservations/P-9', { status: 'departed' })).data.status, 'departed'); assert.equal(ctx.rooms.get(property, free.id).housekeeping, 'dirty');
});

test('rooms and turnover tasks move together', async () => {
  const t = ctx.tasks.create(property, { title: 'Turn over room 201', department: 'housekeeping', issue: 'turnover', source: 'system', roomId: 'rm_l201', noGuest: true }, { kind: 'system', name: 'HotelOS' });
  ctx.db.run("UPDATE tasks SET status = 'done', completed_at = created_at WHERE room_id = 'rm_l201' AND issue = 'turnover' AND id != ?", t.id); ctx.db.run("UPDATE rooms SET housekeeping = 'dirty' WHERE id = 'rm_l201'");
  await staff.patch(`/tasks/${t.id}`, { status: 'in_progress' }); assert.equal((await staff.get('/rooms/rm_l201')).data.housekeeping, 'cleaning');
  await staff.patch('/rooms/rm_l201', { housekeeping: 'inspected' }); const done = (await staff.get(`/tasks/${t.id}`)).data; assert.equal(done.status, 'done'); assert.equal(done.assignee.name, 'Maria Santos'); assert.ok(done.startedAt && done.completedAt);
  const reopened = (await staff.patch(`/tasks/${t.id}`, { status: 'open' })).data; assert.equal(reopened.completedAt, null); assert.equal(reopened.assignee, null);
  const occupied = ctx.rooms.list(property).find((r) => r.occupied); assert.equal((await staff.patch(`/rooms/${occupied.id}`, { outOfOrder: true })).status, 409);
});

test('late tasks are raised once', async () => {
  const t = (await staff.post('/tasks', { title: 'Late one', department: 'spa', dueAt: new Date(Date.now() - 60_000).toISOString() })).data; assert.equal(t.overdue, true);
  ctx.tasks.sweepOverdue(); ctx.tasks.sweepOverdue();
  assert.equal((await staff.get(`/tasks/${t.id}`)).data.events.filter((e) => e.kind === 'escalated').length, 1);
});

test('erasing a guest removes the person and keeps the numbers', async () => {
  const id = departedGuests(ctx).at(-1); const g = (await admin.get(`/guests/${id}`)).data;
  const money = ctx.db.get('SELECT SUM(amount_minor) AS n FROM folio_lines').n;
  assert.equal((await admin.del('/guests/gst_demo_james/personal-data')).status, 409);
  const file = (await admin.get(`/guests/${id}/export`)).data; assert.equal(file.guest.email, g.email); assert.equal(file.stays[0].folio.currency, 'GBP');
  assert.equal((await admin.del(`/guests/${id}/personal-data`)).status, 204);
  for (const { name } of ctx.db.all("SELECT name FROM sqlite_master WHERE type = 'table'")) assert.ok(!JSON.stringify(ctx.db.all(`SELECT * FROM ${name}`)).includes(g.name), `${name} still has the name`);
  assert.equal(ctx.db.get('SELECT SUM(amount_minor) AS n FROM folio_lines').n, money);
});

test('suggestions need evidence', () => {
  const base = { firstName: 'Ana', preferences: {}, accessibility: null, stayCount: 0, history: [], lastStayFaults: [], lastRating: null, nights: 2 };
  assert.deepEqual(predict(base), []);
  assert.deepEqual(predict({ ...base, history: [{ issue: 'towels', stay_id: 'a' }] }), [], 'once is not a habit');
  assert.match(predict({ ...base, stayCount: 2, history: [{ issue: 'towels', stay_id: 'a' }, { issue: 'towels', stay_id: 'b' }] })[0].reason, /two earlier stays/);
  assert.equal(predict({ ...base, preferences: { Pillow: 'firm' }, thisStay: new Set(['bedding']) }).length, 0, 'already done');
});

test('card payment: server sets the amount, webhook is signed and counted once', async () => {
  const made = []; const real = new Stripe('sk_test_x'); const secret = 'whsec_test';
  const stripe = { webhooks: real.webhooks, checkout: { sessions: { create: async (o) => { made.push(o); return { id: `cs_${made.length}`, url: `https://checkout.stripe.example/${made.length}` }; }, expire: async (id) => { made.push({ expired: id }); } } } };
  const a = await boot({ STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: secret, PUBLIC_WEB_URL: 'https://stay.example.com/' }, { stripe }, { demoHistoryDays: 12 });
  const g = a.client((await a.as('guest')).token); assert.equal((await g.get('/config')).data.paymentsEnabled, true);
  const { balanceMinor } = (await g.get('/guest/folio')).data;
  const pay = (await g.post('/guest/folio/pay', { amountMinor: 1, success_url: 'https://evil.example' })).data; assert.deepEqual(pay, { status: 'redirect', url: 'https://checkout.stripe.example/1' });
  assert.equal(made[0].line_items[0].price_data.unit_amount, balanceMinor); assert.match(made[0].success_url, /^https:\/\/stay\.example\.com\/stay\/bill/); assert.doesNotMatch(JSON.stringify(made[0]), /evil/);
  assert.equal((await g.post('/guest/folio/pay')).data.url, pay.url, 'the open page is reused'); assert.equal(made.length, 1);
  const event = (id, session, type = 'checkout.session.completed') => JSON.stringify({ id, object: 'event', type, data: { object: { id: session, payment_status: 'paid', amount_total: balanceMinor, currency: 'gbp' } } });
  const post = (raw, sig = real.webhooks.generateTestHeaderString({ payload: raw, secret })) => a.request('POST', '/api/stripe/webhook', { raw, headers: { 'Content-Type': 'application/json', 'Stripe-Signature': sig } });
  assert.equal((await post(event('evt_0', 'cs_1'), 't=1,v1=bad')).status, 400); assert.equal((await g.get('/guest/folio')).data.balanceMinor, balanceMinor);
  for (const id of ['evt_1', 'evt_1', 'evt_2']) assert.equal((await post(event(id, 'cs_1'))).status, 200);
  assert.equal((await post(event('evt_3', 'cs_unknown'))).status, 200);
  const folio = (await g.get('/guest/folio')).data; assert.equal(folio.balanceMinor, 0); assert.equal(folio.lines.filter((l) => l.description === 'Card payment').length, 1);
  assert.equal((await g.post('/guest/folio/pay')).status, 409);
  await a.close();
});

test('push goes to the right phones and failures are harmless', async () => {
  const sent = []; let fail = false;
  const a = await boot({ PUSH_ENABLED: 'true', LEADS_WEBHOOK_URL: 'https://hooks.example.com/x' }, { fetch: async (url, o) => { sent.push({ url, body: JSON.parse(o.body) }); if (fail) throw new Error('offline'); return new Response(JSON.stringify({ data: [{ status: 'error', details: { error: 'DeviceNotRegistered' } }] })); } }, { demoHistoryDays: 12 });
  const [s, g] = await Promise.all(['staff', 'guest'].map(async (w) => a.client((await a.as(w)).token)));
  const [phone, other] = ['ExponentPushToken[staffstaffstaff1]', 'ExponentPushToken[guestguestguest1]'];
  await s.post('/me/push-token', { token: phone, platform: 'ios' }); await g.post('/me/push-token', { token: other, platform: 'android' }); assert.equal((await s.post('/me/push-token', { token: 'https://evil', platform: 'ios' })).status, 422);
  await s.post('/inbox/sty_demo_james', { text: 'Your taxi is booked' }); await sleep(20);
  assert.equal(sent[0].url, 'https://exp.host/--/api/v2/push/send'); assert.deepEqual(sent[0].body.map((m) => m.to), [other]); assert.equal(a.ctx.db.get('SELECT COUNT(*) AS n FROM push_tokens WHERE token = ?', other).n, 0, 'dead phones are forgotten');
  sent.length = 0; fail = true; const admin2 = a.client((await a.as('admin')).token);
  assert.equal((await admin2.post('/tasks', { title: 'Check minibar', department: 'housekeeping', assigneeId: 'usr_demo_staff' })).status, 201); await sleep(20); assert.deepEqual(sent[0].body.map((m) => m.to), [phone]);
  sent.length = 0; assert.equal((await a.request('POST', '/api/leads', { body: { name: 'Ana', email: 'ana@example.com', company: 'Inns' } })).status, 201); await sleep(20); assert.equal(sent[0].url, 'https://hooks.example.com/x'); assert.equal(sent[0].body.lead.company, 'Inns');
  await a.close();
});

test('demo numbers agree with each other', () => {
  const { db } = ctx; const fresh = require('../src/demo/seed'); fresh.wipe(ctx); assert.equal(db.get('SELECT COUNT(*) AS n FROM properties').n, 0); assert.equal(db.get('SELECT COUNT(*) AS n FROM folio_lines').n, 0); fresh.seed(ctx);
  const n = (sql, ...a) => db.get(sql, ...a).n; const now = new Date().toISOString();
  assert.equal(n("SELECT COUNT(*) AS n FROM (SELECT room_id FROM stays WHERE status = 'in_house' GROUP BY room_id HAVING COUNT(*) > 1)"), 0);
  assert.equal(n('SELECT COUNT(*) AS n FROM stays a JOIN stays b ON a.room_id = b.room_id AND a.id < b.id AND a.check_in < b.check_out AND b.check_in < a.check_out'), 0);
  assert.equal(n("SELECT COUNT(*) AS n FROM (SELECT f.stay_id FROM folio_lines f JOIN stays s ON s.id = f.stay_id WHERE s.status = 'departed' GROUP BY f.stay_id HAVING SUM(amount_minor) != 0)"), 0);
  assert.equal(n('SELECT COUNT(*) AS n FROM tasks WHERE created_at > ? OR completed_at > ? OR completed_at < created_at', now, now), 0); assert.equal(n('SELECT COUNT(*) AS n FROM messages WHERE created_at > ?', now), 0);
  for (const id of ['prp_london', 'prp_bath', 'prp_edinburgh']) {
    const p = ctx.people.getProperty(id); const o = ctx.overview.get(p); assert.ok(o.occupancy.occupied / o.occupancy.total > 0.25); assert.ok(o.tasks.active >= 3 && o.tasks.active < 45);
    const r = ctx.revenue.get(p, 30); assert.equal(r.daily.reduce((x, d) => x + d.revenueMinor, 0), r.revenueMinor); assert.ok(r.occupancy > 0.65 && r.occupancy < 0.95, `${id} ${r.occupancy}`); assert.ok(Math.abs(r.adrMinor * r.occupancy - r.revparMinor) < 20);
    const i = ctx.overview.insights(p, 7); assert.equal(i.daily.reduce((x, d) => x + d.value, 0), i.tasksDone); assert.equal(i.byDepartment.reduce((x, d) => x + d.done, 0), i.tasksDone);
  }
  const j = ctx.stays.row('sty_demo_james'); assert.equal(j.booking_ref, 'BK-1000'); assert.equal(j.status, 'in_house'); assert.equal(j.room_number, '506');
});

test('the live demo keeps moving, stays small, and leaves people alone', async () => {
  const { db } = ctx; ctx.demo.reset(); const james = JSON.stringify([db.all("SELECT * FROM stays WHERE id = 'sty_demo_james'"), db.all("SELECT * FROM tasks WHERE stay_id = 'sty_demo_james'"), db.all("SELECT * FROM messages WHERE stay_id = 'sty_demo_james'"), db.all("SELECT * FROM rooms WHERE id = 'rm_l506'")]);
  const mine = (await staff.post('/tasks', { title: 'Mine', department: 'housekeeping', roomId: 'rm_l202' })).data; await staff.patch('/rooms/rm_l203', { note: 'Leave this' });
  const watched = () => JSON.stringify([db.get('SELECT * FROM tasks WHERE id = ?', mine.id), db.get("SELECT * FROM rooms WHERE id = 'rm_l203'")]); const before = watched();
  const emergencies = db.get("SELECT COUNT(*) AS n FROM tasks WHERE priority = 'emergency'").n;
  let events = 0; for (let i = 0; i < 400; i += 1) { if (ctx.demo.tick()) events += 1; if (i % 5 === 0) db.run("UPDATE tasks SET started_at = strftime('%Y-%m-%dT%H:%M:%fZ', started_at, '-5 minutes') WHERE status = 'in_progress' AND stay_id IS NOT 'sty_demo_james'"); }
  assert.ok(events > 100, `${events} events`); assert.equal(watched(), before);
  assert.equal(JSON.stringify([db.all("SELECT * FROM stays WHERE id = 'sty_demo_james'"), db.all("SELECT * FROM tasks WHERE stay_id = 'sty_demo_james'"), db.all("SELECT * FROM messages WHERE stay_id = 'sty_demo_james'"), db.all("SELECT * FROM rooms WHERE id = 'rm_l506'")]), james);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM tasks WHERE priority = 'emergency'").n, emergencies); assert.ok(ctx.overview.get(property).tasks.active < 45);
});

test('serves the web app with a policy that fits it', async () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'hotelos-dist-')); fs.mkdirSync(path.join(dist, 'assets')); const inline = "document.documentElement.dataset.theme='dark'";
  fs.writeFileSync(path.join(dist, 'index.html'), `<!doctype html><script>${inline}</script><script type="module" src="/assets/a-1.js"></script>`); fs.writeFileSync(path.join(dist, 'assets', 'a-1.js'), 'console.log(1)');
  const a = await boot({ WEB_DIST: dist }, {}, { demoHistoryDays: 12 });
  const page = await a.request('GET', '/app/rooms'); assert.equal(page.status, 200); assert.match(page.data, /doctype/); assert.equal(page.headers.get('cache-control'), 'no-cache');
  const hash = require('node:crypto').createHash('sha256').update(inline).digest('base64'); const csp = page.headers.get('content-security-policy'); assert.ok(csp.includes(`script-src 'self' 'sha256-${hash}'`)); assert.doesNotMatch(csp.match(/script-src[^;]*/)[0], /unsafe/);
  const js = await a.request('GET', '/assets/a-1.js'); assert.equal(js.data, 'console.log(1)'); assert.match(js.headers.get('cache-control'), /immutable/); assert.equal(js.headers.get('content-encoding'), 'gzip');
  assert.equal((await a.request('GET', '/assets/old.js')).status, 404); assert.equal((await a.request('GET', '/api/nope')).status, 401);
  assert.doesNotMatch(String((await a.request('GET', '/%2e%2e/%2e%2e/package.json')).data), /"dependencies"/); assert.equal((await a.request('GET', '/%E0%A4%A.js')).status, 400);
  await a.close(); fs.rmSync(dist, { recursive: true });
});

test('check-in and check-out can be shown at any hour', async () => {
  const fresh = require('../src/demo/seed'); const { db } = ctx; const day = localDate(new Date(), 'Europe/London');
  for (const hour of ['00:10', '06:30', '11:20', '15:30', '21:45', '23:50']) {
    fresh.wipe(ctx); fresh.seed(ctx, zoned(day, hour, 'Europe/London'));
    const late = db.all("SELECT s.*, r.housekeeping, r.type, r.out_of_order FROM stays s JOIN rooms r ON r.id = s.room_id WHERE s.id LIKE 'sty_demo_late%'"); assert.equal(late.length, 2);
    for (const s of late) { assert.equal(s.status, 'booked', hour); assert.equal(s.check_in, day); assert.ok(['clean', 'inspected'].includes(s.housekeeping), `${hour} ${s.housekeeping}`); assert.equal(s.type, s.room_type); assert.equal(db.get("SELECT COUNT(*) AS n FROM stays WHERE room_id = ? AND status = 'in_house'", s.room_id).n, 0); }
    assert.ok(db.get("SELECT COUNT(*) AS n FROM rooms WHERE property_id = 'prp_london' AND housekeeping IN ('dirty','cleaning')").n >= 2, `${hour} shows no rooms waiting`);
    const out = db.get("SELECT * FROM stays WHERE id = 'sty_demo_leaving'"); assert.equal(out.status, 'in_house'); assert.equal(out.check_out, day);
  }
  ctx.demo.reset(); for (let i = 0; i < 150; i += 1) ctx.demo.tick();
  assert.equal(db.get("SELECT COUNT(*) AS n FROM stays WHERE id LIKE 'sty_demo_late%' AND status = 'booked'").n, 2);
  for (const id of ['sty_demo_late1', 'sty_demo_late2']) assert.equal((await staff.post(`/stays/${id}/check-in`, { roomId: ctx.stays.row(id).room_id })).status, 200);
  assert.equal((await staff.post('/stays/sty_demo_leaving/check-out')).status, 200);
});

test('each demo hotel has its own character', () => {
  ctx.demo.reset(); const [london, bath, edinburgh] = ['prp_london', 'prp_bath', 'prp_edinburgh'].map((id) => { const p = ctx.people.getProperty(id); return { ...ctx.overview.insights(p, 30), late: ctx.overview.get(p).tasks.overdue, reviews: ctx.db.get('SELECT AVG(rating) AS a FROM reviews WHERE property_id = ?', id).a }; });
  assert.ok(bath.onTimeRate > london.onTimeRate && london.onTimeRate > edinburgh.onTimeRate + 0.05); assert.ok(bath.medianMinutes < london.medianMinutes && london.medianMinutes < edinburgh.medianMinutes);
  assert.ok(bath.reviews > london.reviews && london.reviews > edinburgh.reviews); assert.ok(bath.late < edinburgh.late); assert.ok(edinburgh.problemRooms.slice(0, 3).some((r) => ['301', '206'].includes(r.roomNumber)));
});

test('the handover says which day guests arrive', () => {
  const base = { shift: 'afternoon', now: new Date(), occupied: 5, total: 10, tasks: [], flags: [], doneThisShift: 0, medianMinutes: null, rooms: { ready: 3, dirty: 0, cleaning: 0 }, suggestions: 0, unread: 0, tomorrowName: 'Thursday 31 December' };
  const a = (guestName, tomorrow) => ({ guestName, vip: false, roomNumber: '101', note: null, tomorrow }); const { writeHandover } = require('../src/ai/handoverWriter');
  const both = writeHandover({ ...base, arrivals: [a('A B', false), a('C D', true), a('E F', true)] }); assert.match(both, /One guest is still to arrive today\./); assert.match(both, /Two guests arrive tomorrow, Thursday 31 December\./);
  const later = writeHandover({ ...base, arrivals: [a('C D', true)] }); assert.match(later, /Everyone due today has arrived/); assert.doesNotMatch(later, /still to arrive/);
});

test('command line: create an organisation, back it up, read it back', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hotelos-cli-')); const env = { ...process.env, NODE_ENV: 'production', DATABASE_FILE: path.join(dir, 'a.db'), JWT_SECRET: '' };
  const cli = (name, ...args) => execFileSync(process.execPath, [path.join(__dirname, `../src/cli/${name}.js`), ...args], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const out = cli('create-org', '--org', 'Example Hotels', '--property', 'Example One', '--city', 'York', '--currency', 'gbp', '--timezone', 'Europe/London', '--admin-name', 'Ana', '--admin-email', 'ana@example.com');
  assert.match(out, /Password: {4}\S{14,}/); assert.throws(() => cli('create-org', '--org', 'x'), /Enter/); assert.match(cli('leads'), /No demo requests/);
  cli('backup', path.join(dir, 'b.db')); const copy = openDatabase(path.join(dir, 'b.db')); assert.equal(copy.get('SELECT email FROM users').email, 'ana@example.com'); assert.equal(copy.get('SELECT must_change_password AS m FROM users').m, 1); copy.close();
  fs.rmSync(dir, { recursive: true });
});

test('a failed transaction leaves nothing and sends nothing', () => {
  const db = openDatabase(':memory:'); let sent = 0; const put = (k) => db.run('INSERT INTO settings VALUES (?, ?)', k, 'x');
  assert.throws(() => db.tx(() => { put('a'); db.afterCommit(() => { sent += 1; }); throw new Error('stop'); }), /stop/);
  db.tx(() => { put('b'); try { db.tx(() => { put('c'); db.afterCommit(() => { sent += 10; }); throw new Error('inner'); }); } catch { /* keep the outer work */ } db.afterCommit(() => { sent += 100; }); });
  assert.deepEqual(db.all('SELECT key FROM settings').map((r) => r.key), ['b']); assert.equal(sent, 100); assert.throws(() => db.run("INSERT INTO rooms (id, property_id, number, floor, type) VALUES ('r','none','1',1,'suite')"), /FOREIGN KEY/); db.close();
});
