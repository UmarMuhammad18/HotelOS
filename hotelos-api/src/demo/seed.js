'use strict';
/**
 * Builds the demo organisation from a fixed random seed, relative to now. Everything is derived in one direction:
 * stays decide room state, folios and occupancy; tasks happen inside stays; every report is then computed from those rows.
 */
const { lowerFirst } = require('../lib/text');
const bcrypt = require('bcryptjs');
const { addDays, localDate, localHour, zoned, weekday, iso, longDay, DAY } = require('../lib/time');
const { GROUPS, STAFF } = require('./people');
const { REQUESTS, EMERGENCIES, REVIEWS, TALKS, PREFS, NOTES, ACCESS } = require('./content');
const { writeHandover } = require('../ai/handoverWriter');

const ORG = 'org_demo';
const TZ = 'Europe/London';
const HOUR = 3_600_000;
const FUTURE_DAYS = 30;
const DUE = { low: 240, normal: 60, high: 30, emergency: 5 };

// p = chance that a free room sells tonight, Sunday to Saturday.
const HOTELS = [
  { id: 'prp_london', name: 'Aldermoor London', city: 'London', floors: 6, phone: '+44 20 7946 0142', wifi: 'Aldermoor Guest', pass: 'claret-lantern-48', prefix: 'l', rates: { standard: 18900, deluxe: 24900, suite: 42000 }, p: [0.5, 0.68, 0.76, 0.76, 0.7, 0.6, 0.62], perDay: 0.42, active: 11, ooo: '303', oooNote: 'Ceiling being repaired after a leak' },
  { id: 'prp_bath', name: 'Aldermoor Bath', city: 'Bath', floors: 3, phone: '+44 1225 496 0155', wifi: 'Aldermoor Guest', pass: 'honey-stone-24', prefix: 'b', rates: { standard: 16500, deluxe: 21500, suite: 34000 }, p: [0.42, 0.44, 0.48, 0.54, 0.6, 0.8, 0.8], perDay: 0.36, active: 5, ooo: null },
  { id: 'prp_edinburgh', name: 'Aldermoor Edinburgh', city: 'Edinburgh', floors: 4, phone: '+44 131 496 0163', wifi: 'Aldermoor Guest', pass: 'old-town-32', prefix: 'e', rates: { standard: 15900, deluxe: 20500, suite: 33000 }, p: [0.46, 0.54, 0.6, 0.62, 0.64, 0.74, 0.74], perDay: 0.38, active: 7, ooo: '204', oooNote: 'New carpet being fitted' },
];
/**
 * Each hotel has its own character, so comparing them means something.
 * speed scales every task, repairs scales maintenance on top, turnover is hours before a room is started, before/recent bend the last months.
 */
const PROFILES = {
  prp_london: { speed: 1.2, repairs: 1.02, turnover: [0.4, 2.3], late: 2, older: 1.18, monthAgo: 1.04, today: 0.96 },
  prp_bath: { speed: 0.7, repairs: 0.75, turnover: [0.2, 1.5], late: 0, older: 1.12, monthAgo: 1.02, today: 0.98 },
  prp_edinburgh: { speed: 1.4, repairs: 1.35, turnover: [0.5, 3.1], late: 4, older: 1.32, monthAgo: 1.3, today: 0.86, trouble: { 301: 0.4, 206: 0.3 } },
};
const JAMES_ROOM = '506';
/** Stays the demo can always count on at Aldermoor London, whatever the hour. The simulation leaves them alone. Days are relative to today; the room is empty from `free`. */
const FIXED = {
  [JAMES_ROOM]: { id: 'sty_demo_james', from: -2, to: 2, free: -2, james: true },
  204: { id: 'sty_demo_late1', from: 0, to: 2, free: -1, expected: true, vip: true },
  407: { id: 'sty_demo_late2', from: 0, to: 3, free: -1, expected: true },
  308: { id: 'sty_demo_leaving', from: -2, to: 0, free: -2, leaving: true },
};

function rng(seed) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return {
    next, chance: (p) => next() < p, between: (lo, hi) => lo + (hi - lo) * next(), int: (lo, hi) => Math.floor(lo + (hi - lo + 1) * next()),
    pick: (list) => list[Math.floor(next() * list.length)],
    weighted(list, weight = (x) => x.w) { let n = next() * list.reduce((s, x) => s + weight(x), 0); for (const x of list) { n -= weight(x); if (n <= 0) return x; } return list.at(-1); },
    /** Skewed like real waiting times: most near the middle, a few long. */
    around: (median, spread = 0.45) => median * Math.exp(spread * Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next())),
  };
}

let demoHashes = null;
const slug = (s) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[øØ]/g, 'o').toLowerCase().replace(/[^a-z]+/g, '');

function seed(ctx, now = new Date()) {
  const { db, config } = ctx;
  const R = rng(48_2024);
  const nowMs = now.getTime();
  const nowIso = iso(now);
  const today = localDate(now, TZ);
  const hourNow = localHour(now, TZ);
  const HISTORY = config.demoHistoryDays;
  const midnight = new Map();
  /** The instant at a decimal hour on a date, for example at('2026-05-01', 14.5). */
  const at = (date, hour) => { let m = midnight.get(date); if (m === undefined) { m = zoned(date, '00:00', TZ).getTime(); midnight.set(date, m); } return m + hour * HOUR; };
  const counters = {};
  const id = (kind) => { counters[kind] = (counters[kind] ?? 0) + 1; return `${kind}_demo${String(counters[kind]).padStart(5, '0')}`; };
  const hashes = demoHashes ??= Object.fromEntries(['admin123', 'manager123', 'staff123'].map((p) => [p, bcrypt.hashSync(p, config.isTest ? 4 : 8)]));

  db.tx(() => {
    db.insert('organisations', { id: ORG, name: 'Aldermoor Hotels', demo: 1, created_at: iso(at(addDays(today, -HISTORY - 30), 9)) });
    HOTELS.forEach((h, position) => db.insert('properties', { id: h.id, org_id: ORG, name: h.name, city: h.city, currency: 'GBP', timezone: TZ, phone: h.phone, wifi_name: h.wifi, wifi_password: h.pass, position, created_at: iso(at(addDays(today, -HISTORY - 30), 9)) }));
    const addUser = (u, properties) => {
      db.insert('users', { org_id: ORG, active: 1, created_at: iso(at(addDays(today, -HISTORY - 20), 10)), password_hash: '!', ...u });
      for (const p of properties) db.insert('user_properties', { user_id: u.id, property_id: p });
    };
    addUser({ id: 'usr_demo_admin', name: 'Priya Shah', email: 'admin@hotelos.app', role: 'admin', demo_login: 1, password_hash: hashes.admin123 }, []);
    addUser({ id: 'usr_demo_manager', name: 'Tom Whitfield', email: 'manager@hotelos.app', role: 'manager', demo_login: 1, password_hash: hashes.manager123 }, ['prp_london', 'prp_bath']);
    addUser({ id: 'usr_demo_ednmanager', name: 'Isobel Cairns', email: 'isobel.cairns@aldermoor.example', role: 'manager', shift: 'morning' }, ['prp_edinburgh']);

    let bookingRef = 1000;
    for (const h of HOTELS) seedHotel(h, () => { bookingRef += 1; return `BK-${bookingRef}`; }, addUser);

    db.insert('audit', { id: id('aud'), org_id: ORG, property_id: null, actor: 'Priya Shah', action: 'team.added', target: 'demo@hotelos.app', detail: 'Role: staff', created_at: iso(nowMs - 21 * DAY) });
    db.insert('audit', { id: id('aud'), org_id: ORG, property_id: 'prp_london', actor: 'Priya Shah', action: 'property.updated', target: 'Aldermoor London', detail: 'Changed: quiet hours start', created_at: iso(nowMs - 9 * DAY - 3 * HOUR) });
    db.run("INSERT INTO settings (key, value) VALUES ('demo_seeded_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", nowIso);
  });

  function seedHotel(h, nextRef, addUser) {
    const profile = PROFILES[h.id];
    /** 1 is the profile's normal speed. Slides from `older` through `monthAgo` to `today`. */
    const trend = (ms) => { const days = Math.max(0, (nowMs - ms) / DAY); return days < 30 ? profile.today + (profile.monthAgo - profile.today) * (days / 30) : profile.monthAgo + (profile.older - profile.monthAgo) * Math.min(1, (days - 30) / 120); };
    // ------------------------------------------------ team
    const team = {};
    for (const [name, department, shift] of STAFF[h.id]) {
      const demo = name === 'Maria Santos';
      const user = { id: demo ? 'usr_demo_staff' : id('usr'), name, department, shift };
      const seen = hourNow >= 6 && hourNow < 14 ? 'morning' : hourNow >= 14 && hourNow < 22 ? 'afternoon' : 'night';
      addUser({
        id: user.id, name, email: demo ? 'demo@hotelos.app' : `${slug(name.split(' ')[0])}.${slug(name.split(' ').slice(1).join(''))}@aldermoor.example`, role: 'staff', department, shift,
        ...(demo ? { demo_login: 1, password_hash: hashes.staff123 } : {}), last_seen_at: iso(shift === seen ? nowMs - R.int(1, 25) * 60_000 : nowMs - R.int(8, 20) * HOUR),
      }, [h.id]);
      (team[department] ??= []).push(user);
    }
    const shiftAtHour = (hr) => { const x = ((hr % 24) + 24) % 24; return x >= 6 && x < 14 ? 'morning' : x >= 14 && x < 22 ? 'afternoon' : 'night'; };
    const worker = (department, ms) => {
      const list = team[department] ?? team.front_desk;
      const shift = shiftAtHour((ms - at(localDate(new Date(ms), TZ), 0)) / HOUR);
      const on = list.filter((u) => u.shift === shift || (u.shift === null && shift === 'morning'));
      return R.pick(on.length ? on : list);
    };
    const hasSpa = !!team.spa;

    // ------------------------------------------------ rooms
    const rooms = [];
    for (let floor = 1; floor <= h.floors; floor += 1) for (let n = 1; n <= 8; n += 1) {
      const type = n <= 5 ? 'standard' : n <= 7 ? 'deluxe' : 'suite';
      const number = `${floor}0${n}`;
      rooms.push({ id: `rm_${h.prefix}${number}`, number, floor, type, rate: h.rates[type] + (floor - 1) * 200 });
    }

    // ------------------------------------------------ stays, room by room
    const start = addDays(today, -HISTORY);
    const end = addDays(today, FUTURE_DAYS);
    const blocks = [];
    for (const room of rooms) {
      const fixed = h.id === 'prp_london' ? FIXED[room.number] : undefined;
      const closed = room.number === h.ooo;
      let d = start;
      while (d < end) {
        if (fixed && d === addDays(today, fixed.from)) { d = addDays(today, fixed.to); blocks.push({ room, from: addDays(today, fixed.from), to: d, fixed, james: fixed.james }); continue; }
        if (fixed && d >= addDays(today, fixed.free) && d < addDays(today, fixed.from)) { d = addDays(d, 1); continue; }
        if (closed && d >= addDays(today, -4) && d < addDays(today, 5)) { d = addDays(d, 1); continue; }
        const lead = Math.max(0, (Date.parse(d) - Date.parse(today)) / DAY);
        const pace = lead ? Math.max(0.16, 0.9 - lead / 22) : 1;
        if (!R.chance(h.p[weekday(d)] * pace)) { d = addDays(d, 1); continue; }
        let to = addDays(d, R.weighted([[1, 24], [2, 32], [3, 21], [4, 11], [5, 7], [7, 5]], (x) => x[1])[0]);
        if (fixed && d < addDays(today, fixed.free) && to > addDays(today, fixed.free)) to = addDays(today, fixed.free);
        if (closed && d < addDays(today, -4) && to > addDays(today, -4)) to = addDays(today, -4);
        blocks.push({ room, from: d, to });
        d = to;
      }
    }
    blocks.sort((a, b) => a.from.localeCompare(b.from) || a.room.number.localeCompare(b.room.number));

    // ------------------------------------------------ guests
    const guests = [];
    const names = new Set();
    function newGuest(createdMs) {
      let g; let first; let last;
      do { g = R.weighted(GROUPS); first = R.pick(g.first); last = R.pick(g.last); } while (names.has(`${first} ${last}`) || (first === 'James' && last === 'Harrington'));
      names.add(`${first} ${last}`);
      const preferences = {};
      if (R.chance(0.24)) for (let i = R.int(1, 2); i > 0; i -= 1) { const [k, v] = R.pick(PREFS); preferences[k] = R.pick(v); }
      const vip = R.chance(0.06);
      return {
        id: id('gst'), first, last, vip, lang: g.lang, stays: 0, until: '', preferences, tier: vip ? R.pick(['gold', 'platinum']) : R.chance(0.16) ? R.pick(['silver', 'silver', 'gold']) : 'none',
        notes: R.chance(0.06) ? R.pick(NOTES) : '', accessibility: R.chance(0.025) ? R.pick(ACCESS) : null, created: Math.min(createdMs, nowMs - HOUR),
      };
    }
    const james = {
      id: 'gst_demo_james', first: 'James', last: 'Harrington', vip: true, lang: 'en', stays: 0, until: '9999', tier: 'platinum', accessibility: null, created: at(addDays(today, -HISTORY + 4), 11),
      preferences: { Pillow: 'feather-free', 'Room temperature': '18°C', Newspaper: 'Financial Times', Drink: 'Earl Grey with oat milk' }, notes: 'Architect, usually here for site visits near the river. Likes a high floor away from the lift. Early starter.',
    };
    if (h.id === 'prp_london') guests.push(james);
    const departedDeluxe = blocks.filter((b) => b.room.type === 'deluxe' && b.to < addDays(today, -20) && b.to > b.from);
    const jamesPast = h.id === 'prp_london' && departedDeluxe.length > 8 ? [0.12, 0.42, 0.78].map((f) => departedDeluxe[Math.floor(departedDeluxe.length * f)]) : [];

    // ------------------------------------------------ write stays with their arrival and departure moments
    const freeFrom = new Map(); // room id -> when the next guest can walk in
    const stays = [];
    for (const b of blocks) {
      let guest = null;
      if (b.james || jamesPast.includes(b)) guest = james;
      else {
        // Try a few past guests who have been away for a week, rather than searching all of them.
        const awaySince = addDays(b.from, -6);
        for (let i = R.chance(0.26) && guests.length > 5 ? 8 : 0; i > 0 && !guest; i -= 1) { const g = R.pick(guests); if (g !== james && g.until < awaySince) guest = g; }
        if (!guest || b.fixed?.vip) { guest = newGuest(at(b.from, 9) - R.int(3, 40) * DAY); if (b.fixed?.vip) { guest.vip = true; guest.tier = 'gold'; } guests.push(guest); }
      }
      if (guest !== james) guest.until = b.to;
      const late = R.chance(0.08);
      const inHour = Math.max(R.chance(0.14) ? R.between(12.2, 15) : 15 + Math.abs(R.around(2.4, 0.6)), 0);
      let arrives = at(b.from, Math.min(inHour, 23.2));
      const ready = freeFrom.get(b.room.id) ?? 0;
      if (arrives < ready + 0.4 * HOUR) arrives = ready + R.between(0.4, 1.1) * HOUR;
      const leaves = at(b.to, late ? R.between(11.4, 12.9) : R.between(6.8, 11.1));
      if (b.james) { b.arrives = at(b.from, 16.2); b.leaves = at(b.to, 9.5); } else { b.arrives = b.fixed?.expected ? Math.max(arrives, nowMs + HOUR) : arrives; b.leaves = b.fixed?.leaving ? Math.max(leaves, nowMs + HOUR) : leaves; }
      const cleanStart = b.leaves + R.between(...profile.turnover) * (h.id === 'prp_edinburgh' ? trend(b.leaves) : 1) * HOUR;
      Object.assign(b, { guest, cleanStart, cleanEnd: cleanStart + R.between(0.5, 0.85) * HOUR, inspected: R.chance(0.45) });
      freeFrom.set(b.room.id, b.cleanEnd);
      b.status = b.leaves <= nowMs ? 'departed' : b.arrives <= nowMs ? 'in_house' : 'booked';
      if (b.status === 'booked' && b.from < today) b.status = 'in_house';
      b.id = b.fixed?.id ?? id('sty');
      b.ref = b.james ? 'BK-1000' : nextRef();
      b.adults = b.james ? 1 : b.room.type === 'suite' ? 2 : R.weighted([[1, 38], [2, 56], [3, 6]], (x) => x[1])[0];
      const dow = weekday(b.from);
      const factor = (dow === 5 || dow === 6 ? 1.1 : dow === 0 ? 0.92 : 1.02) * R.between(0.93, 1.08);
      b.nightly = b.james ? 24500 : Math.round((b.room.rate * factor) / 100) * 100;
      b.source = R.weighted([['Direct', 34], ['Booking.com', 31], ['Expedia', 13], ['Corporate', 14], ['Travel agent', 8]], (x) => x[1])[0];
      b.assigned = !!b.fixed || (b.status !== 'booked' || b.from <= addDays(today, 2) ? !(b.from === today && b.status === 'booked' && !b.guest.vip && R.chance(0.12)) : R.chance(0.35));
      stays.push(b);
    }
    for (const g of guests) {
      db.insert('guests', {
        id: g.id, property_id: h.id, first_name: g.first, last_name: g.last, email: `${slug(g.first)}.${slug(g.last)}@example.com`, phone: `+44 7700 900${String(R.int(0, 999)).padStart(3, '0')}`, language: g.lang,
        vip: g.vip ? 1 : 0, loyalty_tier: g.tier, notes: g.notes, accessibility: g.accessibility, preferences: JSON.stringify(g.preferences), created_at: iso(g.created),
      });
    }

    // London always has a few rooms waiting, so the board shows every state whatever the hour.
    const skipped = new Set(); // guests staying on who have not had today's clean
    if (h.id === 'prp_london') {
      const inside = new Set(stays.filter((s) => s.status === 'in_house').map((s) => s.room.id));
      const expected = new Set(stays.filter((s) => s.status === 'booked' && s.from <= today).map((s) => s.room.id));
      const latest = new Map(stays.filter((s) => s.status === 'departed').map((s) => [s.room.id, s]));
      const empty = [...latest.values()].filter((s) => !inside.has(s.room.id) && s.room.number !== h.ooo && !FIXED[s.room.number]);
      const waiting = empty.filter((s) => s.cleanEnd > nowMs).length;
      // Rooms nobody needs today go first, then the ones left most recently.
      const picked = empty.filter((s) => s.cleanEnd <= nowMs).sort((a, b) => expected.has(a.room.id) - expected.has(b.room.id) || b.leaves - a.leaves).slice(0, Math.max(0, 3 - waiting));
      picked.forEach((s, i) => {
        s.cleanStart = i === 0 && !waiting ? nowMs - 12 * 60_000 : nowMs + (1 + i) * HOUR;
        s.cleanEnd = s.cleanStart + 0.7 * HOUR;
        s.dueBy = nowMs + (2.5 + i) * HOUR;
      });
      stays.filter((s) => s.status === 'in_house' && !s.fixed && s.from < today && s.to > today).slice(0, Math.max(0, 3 - waiting - picked.length)).forEach((s) => skipped.add(s.room.id));
    }

    // ------------------------------------------------ room state right now
    const inRoom = new Map(stays.filter((s) => s.status === 'in_house').map((s) => [s.room.id, s]));
    const lastOut = new Map();
    for (const s of stays) if (s.status === 'departed' && (lastOut.get(s.room.id)?.leaves ?? 0) < s.leaves) lastOut.set(s.room.id, s);
    for (const room of rooms) {
      const guestIn = inRoom.get(room.id);
      const out = lastOut.get(room.id);
      let state = 'inspected'; let cleaned = out?.cleanEnd ?? at(addDays(today, -1), 11.5);
      if (guestIn && guestIn.from < today && guestIn.to > today) {
        // Guests staying on get a daily clean between 9.30 and 15.00.
        const from = R.between(9.4, 14.4); const until = from + R.between(0.35, 0.6);
        state = hourNow < 8.5 ? 'clean' : hourNow < from ? 'dirty' : hourNow < until ? 'cleaning' : 'clean';
        cleaned = at(hourNow >= until ? today : addDays(today, -1), until);
        if (guestIn.from === addDays(today, -1) && hourNow < until) cleaned = Math.min(cleaned, guestIn.arrives - 0.5 * HOUR);
      } else if (guestIn) state = guestIn.from === today ? 'inspected' : 'clean';
      else if (out && out.cleanEnd > nowMs) { state = out.cleanStart > nowMs ? 'dirty' : 'cleaning'; cleaned = out.arrives - HOUR; } else if (out && !out.inspected) state = 'clean';
      if (skipped.has(room.id)) state = 'dirty';
      if (room.number === h.ooo) state = 'clean';
      room.state = state;
      db.insert('rooms', {
        id: room.id, property_id: h.id, number: room.number, floor: room.floor, type: room.type, rate_minor: room.rate, housekeeping: state, out_of_order: room.number === h.ooo ? 1 : 0,
        do_not_disturb: guestIn && !guestIn.james && R.chance(hourNow > 21 || hourNow < 10 ? 0.16 : 0.06) ? 1 : 0, note: room.number === h.ooo ? h.oooNote : null, last_cleaned_at: iso(Math.min(cleaned, nowMs - 60_000)),
      });
    }

    // ------------------------------------------------ stays and folios
    const folio = (s, date, description, category, amount, ms) => db.insert('folio_lines', { id: id('fol'), stay_id: s.id, property_id: h.id, date, description, category, amount_minor: amount, created_at: iso(Math.min(ms, nowMs)) });
    for (const s of stays) {
      db.insert('stays', {
        id: s.id, property_id: h.id, guest_id: s.guest.id, booking_ref: s.ref, room_id: s.assigned ? s.room.id : null, room_type: s.room.type, status: s.status, check_in: s.from, check_out: s.to, adults: s.adults, rate_minor: s.nightly, source: s.source,
        checked_in_at: s.status === 'booked' ? null : iso(s.arrives), checked_out_at: s.status === 'departed' ? iso(s.leaves) : null, created_at: iso(Math.min(s.arrives - R.int(2, 45) * DAY, nowMs - HOUR)),
      });
      if (s.status === 'booked') continue;
      s.guest.stays += 1;
      let total = 0;
      const charge = (...a) => { folio(s, ...a); total += a[3]; };
      let nights = 0;
      for (let d = s.from; d < s.to; d = addDays(d, 1)) { charge(d, 'Room', 'room', s.nightly, s.arrives); nights += 1; }
      const prepaid = !s.james && R.chance(0.45);
      if (prepaid) { folio(s, s.from, 'Paid when booking', 'payment', -nights * s.nightly, s.arrives); total -= nights * s.nightly; }
      if (s.james) {
        folio(s, s.from, 'Deposit paid when booking', 'payment', -24500, s.arrives); total -= 24500;
        for (const [n, hr, what, cat, amount] of [[0, 20.4, 'Dinner in the restaurant', 'food', 4650], [0, 21.8, 'Bar', 'food', 1450], [1, 7.6, 'Breakfast', 'food', 1800], [1, 19.9, 'Club sandwich and a pot of tea, room service', 'food', 2350], [2, 7.4, 'Breakfast', 'food', 1800]]) {
          const ms = at(addDays(s.from, n), hr); if (ms < nowMs) charge(addDays(s.from, n), what, cat, amount, ms);
        }
      } else {
        for (let d = s.from; d < s.to; d = addDays(d, 1)) {
          const extra = (p, hr, what, cat, lo, hi) => { const ms = at(d, hr); if (R.chance(p) && ms > s.arrives && ms < Math.min(s.leaves, nowMs)) charge(d, what, cat, R.int(lo, hi) * 50, ms); };
          extra(0.3, 20, 'Dinner in the restaurant', 'food', 48, 150); extra(0.24, 22, 'Bar', 'food', 14, 64); extra(0.16, 19, 'Room service', 'food', 28, 90); extra(0.09, 18, 'Minibar', 'extras', 8, 30); extra(0.06, 12, 'Parking', 'extras', 50, 50);
          if (hasSpa) extra(0.05, 16, 'Spa treatment', 'spa', 130, 220);
          const next = addDays(d, 1); const breakfast = at(next, 8.2);
          if (!prepaid && R.chance(0.34) && breakfast < Math.min(s.leaves, nowMs)) charge(next, 'Breakfast', 'food', 1800 * s.adults, breakfast);
        }
      }
      if (s.fixed?.leaving && total) folio(s, today, 'Card payment', 'payment', -total, nowMs); // paid up, so check-out goes straight through
      if (s.status === 'departed' && total) folio(s, s.to, 'Card payment', 'payment', -total, s.leaves);
    }

    // ------------------------------------------------ tasks
    const tasks = [];
    let ref = 1000;
    const addTask = (t) => { const task = { id: id('tsk'), pri: 'normal', source: 'guest', text: '', ...t }; tasks.push(task); return task; };
    /** Works out who did it and when, up to now. */
    function schedule(t, minutes) {
      const who = worker(t.dep, t.created);
      const done = t.created + minutes * 60_000;
      const started = t.created + minutes * 60_000 * R.between(0.25, 0.55);
      t.due ??= t.created + DUE[t.pri] * 60_000;
      if (done <= nowMs) Object.assign(t, { status: 'done', who, started, done });
      else if (started <= nowMs) Object.assign(t, { status: 'in_progress', who, started });
      else if (R.chance(0.5)) Object.assign(t, { status: 'assigned', who });
      else t.status = 'open';
      return t;
    }
    const pace = (ms, department) => trend(ms) * profile.speed * (department === 'maintenance' ? profile.repairs : 1);
    const menu = REQUESTS.filter((q) => !q.spa || hasSpa);
    const make = (q, s, created, says = R.pick(q.says), extra = {}) => addTask({ dep: q.dep, issue: q.issue, title: q.title, guestTitle: q.guest, pri: q.pri ?? 'normal', text: says, stay: s, room: s.room, created, source: R.chance(0.82) ? 'guest' : 'staff', ...extra });

    const nextIn = new Set(stays.map((s) => `${s.room.id} ${s.from}`));
    for (const s of stays) {
      if (s.status === 'booked') continue;
      if (s.status === 'departed' && s.leaves < nowMs) {
        const t = addTask({ dep: 'housekeeping', issue: 'turnover', title: `Turn over room ${s.room.number}`, text: 'Guest has checked out.', room: s.room, created: s.leaves, due: s.dueBy ?? (nextIn.has(`${s.room.id} ${s.to}`) ? Math.max(at(s.to, 15), s.leaves + 2 * HOUR) : s.leaves + 3 * HOUR), source: 'system' });
        const who = worker('housekeeping', s.cleanStart);
        if (s.cleanEnd <= nowMs) Object.assign(t, { status: 'done', who, started: s.cleanStart, done: s.cleanEnd });
        else if (s.cleanStart <= nowMs) Object.assign(t, { status: 'in_progress', who, started: s.cleanStart });
        else t.status = 'open';
      }
      if (s.james) continue;
      for (let d = s.from; d <= s.to; d = addDays(d, 1)) {
        const trouble = R.chance(profile.trouble?.[s.room.number] ?? 0); // rooms with a fault nobody has got to the bottom of
        if (!trouble && !R.chance(h.perDay)) continue;
        const q = trouble ? REQUESTS.find((x) => x.issue === (s.room.number === '301' ? 'aircon' : 'shower')) : R.weighted(menu);
        const created = at(d, R.between(q.at[0], q.at[1]));
        if (created < s.arrives + 0.3 * HOUR || created > Math.min(s.leaves - 0.6 * HOUR, nowMs - 3 * 60_000)) continue;
        const t = schedule(make(q, s, created), Math.max(3, R.around(q.dur * pace(created, q.dep), 0.42)));
        if (t.status !== 'done') { t.status = 'done'; t.who ??= worker(t.dep, created); t.started ??= created + 60_000; t.done = nowMs - 60_000; } // work in hand right now is chosen below
        if (R.chance(0.015)) { t.status = 'cancelled'; t.done = null; }
        // Now and then the same thing goes wrong twice in a day.
        else if (q.dep === 'maintenance' && R.chance(trouble ? 0.3 : 0.07)) {
          const again = t.done + R.between(1.5, 9) * HOUR;
          if (again < Math.min(s.leaves - HOUR, nowMs - 2 * HOUR)) {
            const second = schedule(make(q, s, again, R.pick(['It has stopped working again', 'Same problem again I am afraid', 'This is still not right']), { pri: 'high', repeatOf: t, source: 'guest' }), R.around(24 * pace(again, 'maintenance'), 0.35));
            schedule(addTask({ dep: 'guest_relations', issue: 'follow_up', title: 'Check in with this guest: repeat problem', pri: 'high', stay: s, room: s.room, created: again + 1000, source: 'ai', text: `${q.title} was reported twice within 24 hours.` }), R.around(14, 0.3));
            if (second.status !== 'done') { second.status = 'done'; second.done = nowMs - 5 * 60_000; }
          }
        }
      }
    }
    // A handful of real emergencies over the months.
    const longStays = stays.filter((s) => s.status === 'departed' && s.leaves - s.arrives > 30 * HOUR);
    for (let i = 0; i < Math.round(HISTORY / (h.floors > 4 ? 22 : 38)); i += 1) {
      const s = R.pick(longStays); const [type, dep, title, text] = R.pick(EMERGENCIES);
      schedule(addTask({ dep, issue: `emergency_${type}`, title, guestTitle: 'Emergency help', pri: 'emergency', text, stay: s, room: s.room, created: s.arrives + R.between(4, 20) * HOUR, source: 'guest' }), R.between(4, 11));
    }

    // ------------------------------------------------ James Harrington's stays
    if (h.id === 'prp_london') {
      const q = (issue) => REQUESTS.find((x) => x.issue === issue);
      jamesPast.forEach((s, i) => {
        const early = s.arrives + 2 * HOUR;
        schedule(make(q('bedding'), s, early, 'Could I swap for feather-free pillows please?', { source: 'guest' }), 18);
        if (i > 0) schedule(make(q('late_checkout'), s, at(addDays(s.to, -1), 18.5), 'Late checkout again if you can, meeting runs until noon', { source: 'guest' }), 9);
      });
      const s = stays.find((x) => x.james);
      const day = (n, hr) => at(addDays(s.from, n), hr);
      const past = (t, minutes) => { if (t.created < nowMs) schedule(t, minutes); else tasks.splice(tasks.indexOf(t), 1); return t; };
      const pillows = past(make(q('bedding'), s, day(0, 16.9), 'Feather-free pillows if you have them, please. Same as last time.', { source: 'guest' }), 14);
      const ac = past(make(q('aircon'), s, day(1, 18.2), 'The AC is rattling a bit when it is on low. Not urgent but I am a light sleeper.', { source: 'guest', title: 'Air conditioning rattles on low' }), 26);
      const food = past(make(q('room_service'), s, day(1, 19.35), 'Club sandwich and a pot of Earl Grey with oat milk please', { source: 'guest' }), 29);
      const taxiAt = Math.max(day(0, 18), nowMs - 34 * 60_000);
      const taxi = addTask({ dep: 'concierge', issue: 'taxi', title: 'Book a taxi for 08:30', guestTitle: 'Taxi, 08:30', text: 'Could you book me a taxi to Paddington for 8.30 tomorrow morning please?', stay: s, room: s.room, created: taxiAt, due: at(addDays(localDate(new Date(taxiAt), TZ), 1), 8.5), source: 'guest', status: 'assigned', who: worker('concierge', nowMs) });
      s.talk = [
        ['guest', pillows.text, day(0, 16.9), pillows], ['assistant', 'We have asked housekeeping to bring your bedding in room 506.', day(0, 16.9) + 2000, pillows], ['staff', 'Welcome back, Mr Harrington. Four feather-free pillows are on their way, and we have put you on the quiet side again.', day(0, 17), null, 'Hannah Osei'], ['guest', 'You remembered! Thank you.', day(0, 17.05), null], ['assistant', 'You are welcome. Message us any time.', day(0, 17.05) + 2000, null],
        ['guest', ac.text, day(1, 18.2), ac], ['assistant', 'We have asked maintenance to look at the air conditioning and temperature in room 506.', day(1, 18.2) + 2000, ac], ['staff', 'Ivan has tightened the vent cover and run it for ten minutes, all quiet. Tell us if it starts again.', day(1, 18.75), null, 'Ben Carlisle'],
        ['guest', food.text, day(1, 19.35), food], ['assistant', 'The kitchen has your order. They will message you if anything needs checking.', day(1, 19.35) + 2000, food],
        ['guest', taxi.text, taxiAt, taxi], ['assistant', 'The concierge has your taxi request and will confirm here once it is booked.', taxiAt + 2000, taxi], ['staff', 'Morning traffic towards Paddington can be slow, so I am asking for 8.20 to be safe. I will confirm the car here shortly.', Math.max(taxiAt + 14 * 60_000, nowMs - 18 * 60_000), null, 'Marcus Bell'],
      ].filter((m) => m[2] <= nowMs);
    }

    // ------------------------------------------------ what is on the board right now
    const present = stays.filter((s) => s.status === 'in_house' && !s.james && s.arrives < nowMs - 2 * HOUR);
    const night = hourNow >= 23 || hourNow < 6.5;
    const board = Math.max(3, Math.round(h.active * (night ? 0.45 : 1)));
    const suited = (hr) => menu.filter((q) => hr >= q.at[0] && hr <= q.at[1]);
    const used = new Set();
    const kinds = new Set(['aircon', 'shower', 'cleaning', 'tv', 'light'].slice(0, Math.max(2, profile.late + 1))); // each kind of job once, so the board looks like a real day
    for (let i = 0; i < board && present.length > i; i += 1) {
      let s; do { s = R.pick(present); } while (used.has(s)); used.add(s);
      const late = i < Math.min(profile.late, night ? 2 : 9);
      const created = nowMs - (late ? R.between(66, 95) : i === 2 ? R.between(9, 16) : R.between(3, 48)) * 60_000;
      const hr = localHour(new Date(created), TZ);
      const pool = night ? REQUESTS.filter((q) => ['towels', 'noise', 'room_service', 'light', 'tv', 'toiletries', 'shower'].includes(q.issue)) : suited(hr);
      const fresh = (pool.length ? pool : menu).filter((x) => !kinds.has(x.issue));
      let q = R.weighted(fresh.length ? fresh : menu);
      if (i === 2 && !night) q = REQUESTS.find((x) => x.issue === 'aircon');
      if (late && !night) q = REQUESTS.find((x) => x.issue === ['shower', 'cleaning', 'tv', 'light'][i]);
      else if (late) q = REQUESTS.find((x) => x.issue === (i ? 'towels' : 'toiletries'));
      kinds.add(q.issue);
      const t = make(q, s, created);
      t.due = created + DUE[t.pri] * 60_000;
      if (night && ['light', 'tv', 'shower'].includes(q.issue)) t.due = at(hourNow < 6.5 ? today : addDays(today, 1), 8.5);
      t.status = i % 3 === 0 ? 'in_progress' : i % 3 === 1 ? 'assigned' : 'open';
      if (t.status !== 'open') t.who = worker(q.dep, nowMs);
      if (t.status === 'in_progress') t.started = created + (nowMs - created) * R.between(0.3, 0.8);
      if (t.source === 'guest' && R.chance(0.6)) s.talk = [['guest', t.text, created, t], ['assistant', `We have passed this to ${{ housekeeping: 'housekeeping', maintenance: 'maintenance', food_beverage: 'the kitchen', concierge: 'the concierge', front_desk: 'the front desk', security: 'security', spa: 'the spa', guest_relations: 'a manager' }[q.dep]}.`, created + 2000, t]];
    }
    if (h.id === 'prp_london') {
      const maria = team.housekeeping.find((u) => u.name === 'Maria Santos');
      const free = present.filter((s) => !used.has(s)).slice(0, 2);
      const jobs = [['towels', 'assigned', 11, 'Could we get two more bath towels please?'], ['bedding', 'assigned', 5, 'Could I have two more pillows please?']];
      free.forEach((s, i) => { used.add(s); make(REQUESTS.find((x) => x.issue === jobs[i][0]), s, nowMs - jobs[i][2] * 60_000, jobs[i][3], { status: jobs[i][1], who: maria, source: 'guest', due: nowMs + (60 - jobs[i][2]) * 60_000 }); });
      const turnover = tasks.find((t) => t.issue === 'turnover' && t.status === 'open');
      if (turnover) Object.assign(turnover, { status: 'assigned', who: maria });
    }

    tasks.sort((a, b) => a.created - b.created);
    const event = (t, kind, text, actor, ms) => db.insert('task_events', { id: id('evt'), task_id: t.id, kind, text, actor, created_at: iso(ms) });
    for (const t of tasks) {
      ref += 1; t.ref = `T-${ref}`;
      const guestName = t.stay ? `${t.stay.guest.first} ${t.stay.guest.last}` : null;
      const byGuest = t.source === 'guest';
      db.insert('tasks', {
        id: t.id, property_id: h.id, ref: t.ref, title: t.title, description: t.repeatOf ? `${t.text}\n\nSecond report in 24 hours. See ${t.repeatOf.ref}: ${t.repeatOf.title}.` : t.text, department: t.dep, priority: t.pri, status: t.status, source: t.source, issue: t.issue, auto_routed: byGuest ? 1 : 0,
        room_id: t.room?.id ?? null, guest_id: t.stay?.guest.id ?? null, stay_id: t.stay?.id ?? null, assignee_id: t.who?.id ?? null, guest_title: byGuest ? t.guestTitle : null, guest_text: byGuest ? t.text : null, repeat_of: t.repeatOf?.id ?? null,
        created_at: iso(t.created), due_at: iso(t.due), started_at: t.started ? iso(t.started) : null, completed_at: t.status === 'done' ? iso(t.done) : null,
      });
      event(t, 'created', byGuest ? 'Asked by the guest, routed by HotelOS' : t.source === 'staff' ? 'Created by the front desk' : t.source === 'ai' ? 'Flagged by HotelOS after a second report' : 'Created when the guest checked out', byGuest ? guestName : t.source === 'staff' ? worker('front_desk', t.created).name : 'HotelOS', t.created);
      if (t.who) event(t, 'assigned', `Assigned to ${t.who.name}`, t.who.name, Math.min((t.started ?? t.created + 60_000) - 30_000, nowMs));
      if (t.started) event(t, 'status', 'Started', t.who.name, t.started);
      if (t.status === 'done') event(t, 'status', 'Completed', t.who.name, t.done);
      if (t.status === 'cancelled') event(t, 'status', 'Cancelled', t.who?.name ?? 'HotelOS', t.created + 4 * 60_000);
      if (t.status !== 'done' && t.status !== 'cancelled' && t.due < nowMs) event(t, 'escalated', 'Past its time', 'HotelOS', t.due + 30_000);
    }
    db.run('UPDATE properties SET next_task_ref = ? WHERE id = ?', ref + 1, h.id);

    // ------------------------------------------------ conversations
    const talkers = present.filter((s) => !s.talk && !used.has(s));
    TALKS.slice(0, h.floors > 4 ? 7 : 4).forEach((talk, i) => {
      const s = talkers[i * 2]; if (!s) return;
      const answered = talk.length > 1;
      const begin = nowMs - (answered ? R.between(2, 18) * HOUR : R.between(6, 40) * 60_000);
      if (begin < s.arrives) return;
      s.talk = talk.map(([who, text, after]) => [who, text, begin + after * 60_000, null, who === 'staff' ? worker('front_desk', begin).name : undefined]).filter((m) => m[2] < nowMs);
    });
    for (const s of stays) {
      if (!s.talk) continue;
      s.talk.forEach(([author, text, ms, task, name], i) => {
        const answered = s.talk.slice(i + 1).some((m) => m[0] !== 'guest');
        db.insert('messages', {
          id: id('msg'), stay_id: s.id, property_id: h.id, author, author_name: name ?? (author === 'guest' ? `${s.guest.first} ${s.guest.last}` : 'HotelOS'), text, task_id: task?.id ?? null,
          read_by_staff: author !== 'guest' || answered || task || nowMs - ms > 3 * HOUR ? 1 : 0, read_by_guest: s.james && i === s.talk.length - 1 && author === 'staff' ? 0 : 1, created_at: iso(Math.min(ms, nowMs)),
        });
      });
    }

    // ------------------------------------------------ reviews
    const recent = stays.filter((s) => s.status === 'departed' && !jamesPast.includes(s) && s.leaves > nowMs - Math.min(70, HISTORY - 2) * DAY && s.leaves < nowMs - 1.2 * DAY).sort((a, b) => b.leaves - a.leaves);
    REVIEWS[h.id].forEach(([rating, comment, source, response], i) => {
      const s = recent[Math.floor(recent.length * (i / REVIEWS[h.id].length) ** 1.5)]; if (!s) return; // more of them lately
      const created = Math.min(s.leaves + R.between(0.4, 2.5) * DAY, nowMs - R.between(1, 5) * HOUR);
      const reply = at(addDays(localDate(new Date(created), TZ), 1), R.between(9.2, 17.5)); // office hours, the next day
      const answered = response && reply < nowMs - HOUR ? reply : null;
      db.insert('reviews', { id: id('rev'), property_id: h.id, stay_id: s.id, guest_name: `${s.guest.first} ${s.guest.last}`, rating, comment, source, response: answered ? response : null, responded_at: answered ? iso(answered) : null, created_at: iso(created) });
      if (answered) db.insert('audit', { id: id('aud'), org_id: ORG, property_id: h.id, actor: h.id === 'prp_edinburgh' ? 'Isobel Cairns' : 'Tom Whitfield', action: 'review.replied', target: `Review from ${s.guest.first} ${s.guest.last}`, detail: `${rating} out of 5`, created_at: iso(answered) });
    });

    // ------------------------------------------------ handovers at the last shift changes
    const doneTasks = tasks.filter((t) => t.status === 'done');
    for (let i = 0, boundary = null; i < 18; i += 1) {
      const from = boundary ?? nowMs;
      const day = localDate(new Date(from - 1), TZ);
      boundary = [at(day, 22), at(day, 14), at(day, 6), at(addDays(day, -1), 22)].find((b) => b < from - HOUR);
      if (boundary < at(start, 0) + 3 * DAY) break;
      const T = boundary; const hr = localHour(new Date(T), TZ); const date = localDate(new Date(T), TZ);
      const shift = hr === 14 ? 'morning' : hr === 22 ? 'afternoon' : 'night';
      const activeThen = tasks.filter((t) => t.created <= T && t.created > T - 2 * DAY && t.status !== 'cancelled' && (!t.done || t.done > T));
      const asTask = (t) => ({ title: t.title, priority: t.pri, department: t.dep, roomNumber: t.room?.number ?? null, guestName: t.stay ? `${t.stay.guest.first} ${t.stay.guest.last}` : null, status: t.started && t.started <= T ? 'in_progress' : t.started && t.started - 20 * 60_000 <= T ? 'assigned' : 'open', assignee: t.started && t.started - 20 * 60_000 <= T ? { name: t.who.name } : null, dueAt: iso(t.due), overdue: t.due < T });
      const shiftFrom = T - 8 * HOUR;
      const closed = doneTasks.filter((t) => t.done > shiftFrom && t.done <= T);
      const mins = closed.filter((t) => t.source !== 'system').map((t) => (t.done - t.created) / 60_000);
      const inHouse = stays.filter((s) => s.status !== 'booked' && s.arrives <= T && s.leaves > T).length;
      const arrivals = stays.filter((s) => s.from === (hr === 22 ? addDays(date, 1) : date) && s.arrives > T).sort((a, b) => b.guest.vip - a.guest.vip).slice(0, 40)
        .map((s) => ({ guestName: `${s.guest.first} ${s.guest.last}`, vip: s.guest.vip, roomNumber: s.room.number, tomorrow: hr === 22, note: s.guest.accessibility ?? (Object.keys(s.guest.preferences).length ? Object.entries(s.guest.preferences).map(([k, v]) => `${k.toLowerCase()} ${v}`).join(', ') : null) }));
      const flags = tasks.filter((t) => t.repeatOf && t.created <= T && t.created > T - 36 * HOUR).slice(-3).map((t) => ({ roomNumber: t.room.number, text: `Reported twice in a day (${lowerFirst(t.title)}). Worth a personal check that it is really fixed.` }));
      if (h.ooo && T > at(addDays(today, -4), 0)) flags.push({ roomNumber: h.ooo, text: `Out of order: ${h.oooNote.toLowerCase()}. Do not sell it.` });
      const dirty = activeThen.filter((t) => t.issue === 'turnover').length;
      const by = worker(hr === 6 ? 'security' : 'front_desk', T - HOUR);
      const hid = id('hnd');
      db.insert('handovers', {
        id: hid, property_id: h.id, shift, created_by: by.name, note: i === 0 && h.id === 'prp_london' ? 'Wine delivery is due at the back door before lunch tomorrow. Sam knows where it goes.' : null, created_at: iso(T - R.int(2, 14) * 60_000),
        narrative: writeHandover({ shift, now: new Date(T), tomorrowName: longDay(addDays(date, 1)), occupied: inHouse, total: rooms.length, tasks: activeThen.map(asTask), arrivals, flags, doneThisShift: closed.length, medianMinutes: mins.length ? Math.round(mins.sort((a, b) => a - b)[mins.length >> 1]) : null, rooms: { ready: Math.max(0, rooms.length - inHouse - dirty - (h.ooo ? 1 : 0)), dirty, cleaning: 0 }, suggestions: 0, unread: 0 }),
        snapshot: JSON.stringify({ taskIds: activeThen.map((t) => t.id), arrivals: arrivals.map(({ tomorrow, ...a }) => a), flags }),
      });
      if (i > 0 || nowMs - T > 0.5 * HOUR) { const next = worker('front_desk', T + HOUR); if (next.id !== by.id) db.insert('handover_acks', { handover_id: hid, user_id: next.id, name: next.name, at: iso(Math.min(T + R.int(3, 25) * 60_000, nowMs)) }); }
    }

    // ------------------------------------------------ the feed
    const feed = [];
    const say = (ms, actor, kind, text, room) => { if (ms <= nowMs && ms > nowMs - 1.5 * DAY) feed.push({ ms, actor, kind, text, room }); };
    for (const t of tasks) {
      if (t.created < nowMs - 2 * DAY) continue;
      const guest = t.stay ? `${t.stay.guest.first} ${t.stay.guest.last}` : 'HotelOS';
      say(t.created, t.source === 'guest' ? guest : 'HotelOS', t.source === 'guest' ? 'guest' : t.source === 'ai' ? 'ai' : 'system', t.source === 'guest' ? `Asked for: ${t.title}` : t.issue === 'turnover' ? 'Room needs turning over' : `Created: ${t.title}`, t.room?.number);
      if (t.started) say(t.started, t.who.name, 'staff', `Started: ${t.title}`, t.room?.number);
      if (t.status === 'done') say(t.done, t.who.name, 'staff', `Completed: ${t.title}`, t.room?.number);
    }
    for (const s of stays) {
      if (s.status === 'booked') continue;
      const name = `${s.guest.first} ${s.guest.last}`;
      say(s.arrives, worker('front_desk', s.arrives).name, 'staff', `Checked in ${name}`, s.room.number);
      if (s.status === 'departed') { const phone = R.chance(0.3); say(s.leaves, phone ? name : worker('front_desk', s.leaves).name, phone ? 'guest' : 'staff', phone ? 'Checked out from their phone' : `Checked out ${name}`, s.room.number); }
    }
    feed.sort((a, b) => a.ms - b.ms).slice(-160).forEach((f) => db.insert('activity', { id: id('act'), property_id: h.id, actor: f.actor, actor_kind: f.kind, text: f.text, room_number: f.room ?? null, created_at: iso(f.ms) }));

    // ------------------------------------------------ notifications for the people you can sign in as
    const inform = (user, ms, title, body, kind, link, read) => db.insert('notifications', { id: id('ntf'), user_id: user, property_id: h.id, title, body, kind, link, read: read ? 1 : 0, created_at: iso(ms) });
    const openNow = tasks.filter((t) => ['open', 'assigned', 'in_progress'].includes(t.status) && t.issue !== 'turnover');
    const late = openNow.filter((t) => t.due < nowMs);
    const bosses = ['usr_demo_admin', ...(h.id === 'prp_edinburgh' ? [] : ['usr_demo_manager'])];
    const badReview = db.get('SELECT * FROM reviews WHERE property_id = ? AND rating <= 3 ORDER BY created_at DESC LIMIT 1', h.id);
    for (const b of bosses) {
      if (badReview) inform(b, Date.parse(badReview.created_at), `New review: ${badReview.rating} out of 5`, `${badReview.guest_name}: ${badReview.comment.slice(0, 140)}`, 'alert', '/app/reviews', false);
      late.forEach((t) => inform(b, t.due + 30_000, `Past its time: ${t.title}`, `Room ${t.room.number}`, 'alert', `/app/tasks?task=${t.id}`, false));
      inform(b, nowMs - 26 * HOUR, 'New shift handover', 'The latest handover is ready to read.', 'info', '/app/handover', true);
    }
    if (h.id === 'prp_london') {
      openNow.filter((t) => t.who?.id === 'usr_demo_staff').forEach((t) => inform('usr_demo_staff', t.created + 60_000, `Assigned to you: ${t.title}`, `Room ${t.room.number}`, 'task', `/app/tasks?task=${t.id}`, false));
      doneTasks.filter((t) => t.dep === 'housekeeping' && t.issue !== 'turnover').slice(-4).forEach((t) => inform('usr_demo_staff', t.created, t.title, `Room ${t.room.number}, Housekeeping`, 'task', `/app/tasks?task=${t.id}`, true));
      const tomorrowRate = addDays(today, 3);
      db.insert('rates', { property_id: h.id, room_type: 'suite', date: tomorrowRate, rate_minor: 46500 });
      db.insert('rate_suggestions', { id: `rat_${h.id}_suite_${tomorrowRate}`, property_id: h.id, room_type: 'suite', date: tomorrowRate, current_minor: 42500, suggested_minor: 46500, reason: 'Four of the six suites sold early for this night, well ahead of the usual pace.', status: 'accepted', created_at: iso(nowMs - 2 * DAY) });
      db.insert('audit', { id: id('aud'), org_id: ORG, property_id: h.id, actor: 'Tom Whitfield', action: 'rate.accepted', target: `Suite, ${tomorrowRate}`, detail: '£425.00 to £465.00', created_at: iso(nowMs - 1.8 * DAY) });
    }

    // ------------------------------------------------ suggestions come from the same rules the live system uses
    const prop = ctx.people.getProperty(h.id);
    const soon = stays.filter((s) => s.status === 'booked' && s.from === today).map((s) => s.id);
    const returning = stays.filter((s) => s.status === 'in_house' && s.from >= addDays(today, -1) && (s.guest.stays > 1 || s.guest.vip) && !s.james).slice(0, 4).map((s) => s.id);
    for (const s of [...soon, ...returning, ...(h.id === 'prp_london' ? ['sty_demo_james'] : [])]) ctx.suggestions.refreshForStay(prop, s);
  }
}

/** Removes the demo organisation and nothing else. Children first, so SQLite has no cascades to chase. */
function wipe(ctx) {
  const { db } = ctx;
  db.tx(() => {
    const mine = `(SELECT id FROM properties WHERE org_id = '${ORG}')`;
    const stays = `(SELECT id FROM stays WHERE property_id IN ${mine})`;
    for (const t of ['task_events WHERE task_id IN (SELECT id FROM tasks WHERE property_id IN $P)', 'messages WHERE property_id IN $P', 'suggestions WHERE property_id IN $P', 'folio_lines WHERE property_id IN $P', 'payments WHERE stay_id IN $S', 'offers WHERE stay_id IN $S',
      'push_tokens WHERE stay_id IN $S', 'reviews WHERE property_id IN $P', 'handover_acks WHERE handover_id IN (SELECT id FROM handovers WHERE property_id IN $P)', 'handovers WHERE property_id IN $P', 'notifications WHERE property_id IN $P', 'activity WHERE property_id IN $P', `audit WHERE org_id = '${ORG}'`,
      'inbound_events WHERE property_id IN $P', 'rates WHERE property_id IN $P', 'rate_suggestions WHERE property_id IN $P', `api_keys WHERE org_id = '${ORG}'`, 'tasks WHERE property_id IN $P', 'stays WHERE property_id IN $P', 'guests WHERE property_id IN $P', 'rooms WHERE property_id IN $P', `users WHERE org_id = '${ORG}'`, `properties WHERE org_id = '${ORG}'`, `organisations WHERE id = '${ORG}'`]) {
      db.exec(`DELETE FROM ${t.replaceAll('$P', mine).replaceAll('$S', stays)}`);
    }
  });
}
module.exports = { seed, wipe, ORG, TZ };
