'use strict';
const P = require('./present');
const E = require('../lib/errors');
const { newId } = require('../lib/ids');
const { iso, localDate, addDays, daysBetween, weekday, weekdayName, longDay } = require('../lib/time');

const SOURCES = { room: 'Rooms', food: 'Food and drink', spa: 'Spa', extras: 'Extras' };
const HORIZON = 14;
const MAX_PENDING = 6;
const pct = (v) => `${Math.round(v * 100)}%`;
const round3 = (v) => Math.round(v * 1000) / 1000;
const roundTo5 = (minor) => Math.max(500, Math.round(minor / 500) * 500);

module.exports = (ctx) => {
  const { db } = ctx;
  const roomCount = (propertyId, type) => db.get(`SELECT COUNT(*) AS n FROM rooms WHERE property_id = ? ${type ? 'AND type = ?' : ''}`, ...(type ? [propertyId, type] : [propertyId])).n;

  /** Rooms slept in or booked, per night, for [from, to]. */
  function soldPerNight(propertyId, from, to, type) {
    const out = new Map();
    for (let d = from; d <= to; d = addDays(d, 1)) out.set(d, 0);
    const rows = db.all(`SELECT check_in, check_out FROM stays WHERE property_id = ? AND status != 'cancelled' AND check_in <= ? AND check_out > ? ${type ? 'AND room_type = ?' : ''}`, ...[propertyId, to, from, ...(type ? [type] : [])]);
    for (const s of rows) for (let d = s.check_in < from ? from : s.check_in; d < s.check_out && d <= to; d = addDays(d, 1)) out.set(d, out.get(d) + 1);
    return out;
  }

  /** Completed nights only, so tonight's unfinished numbers never drag the averages. */
  function totals(property, from, to) {
    const rooms = roomCount(property.id);
    const nights = daysBetween(from, to) + 1;
    const sold = [...soldPerNight(property.id, from, to).values()].reduce((a, b) => a + b, 0);
    const byCategory = new Map(db.all("SELECT category, SUM(amount_minor) AS n FROM folio_lines WHERE property_id = ? AND date BETWEEN ? AND ? AND category != 'payment' GROUP BY category", property.id, from, to).map((r) => [r.category, r.n]));
    const roomRevenue = byCategory.get('room') ?? 0;
    return {
      byCategory, revenueMinor: [...byCategory.values()].reduce((a, b) => a + b, 0),
      adrMinor: sold ? Math.round(roomRevenue / sold) : 0, revparMinor: rooms ? Math.round(roomRevenue / (rooms * nights)) : 0, occupancy: rooms ? round3(sold / (rooms * nights)) : 0,
    };
  }

  /**
   * Expected occupancy = what is booked, plus the usual late bookings for that weekday.
   * The further away the night, the more weight the last eight weeks get.
   */
  function forecast(property, days = HORIZON, type = undefined) {
    const today = localDate(new Date(), property.timezone);
    const rooms = roomCount(property.id, type);
    if (!rooms) return [];
    const past = soldPerNight(property.id, addDays(today, -56), addDays(today, -1), type);
    const usual = Array.from({ length: 7 }, () => []);
    for (const [d, n] of past) usual[weekday(d)].push(n / rooms);
    const booked = soldPerNight(property.id, today, addDays(today, days - 1), type);
    return [...booked].map(([date, n]) => {
      const list = usual[weekday(date)];
      const normal = list.reduce((a, b) => a + b, 0) / (list.length || 1);
      const onBooks = n / rooms;
      const lead = daysBetween(today, date);
      const weight = lead / (lead + 7);
      return { date, booked: round3(onBooks), usual: round3(normal), occupancy: round3(Math.min(1, onBooks + Math.max(0, normal - onBooks) * weight)) };
    });
  }

  /** Looks at the next two weeks and proposes changes. A person decides each one. */
  function refreshSuggestions(property) {
    const today = localDate(new Date(), property.timezone);
    const ideas = [];
    for (const { type } of db.all('SELECT DISTINCT type FROM rooms WHERE property_id = ?', property.id)) {
      const count = roomCount(property.id, type);
      if (count < 3) continue; // too few rooms for a percentage to mean anything
      for (const f of forecast(property, HORIZON, type)) {
        const lead = daysBetween(today, f.date);
        if (lead < 1) continue;
        const current = ctx.stays.rateFor(property.id, type, f.date);
        if (!current) continue;
        let change = 0; let reason = '';
        const left = Math.round((1 - f.booked) * count);
        const plural = `${type} room${left === 1 ? '' : 's'}`;
        if (f.booked >= 0.9 && lead >= 2) { change = 0.12; reason = `Only ${left || 'no'} ${plural} ${left === 1 ? 'is' : 'are'} left for ${longDay(f.date)}. A usual ${weekdayName(f.date)} ends up ${pct(f.usual)} full, so the last ones can carry a higher rate.`; }
        else if (f.booked >= f.usual - 0.05 && f.booked >= 0.6 && lead >= 5) { change = 0.08; reason = `${cap(type)} rooms are already ${pct(f.booked)} booked for ${longDay(f.date)}, ${lead} days ahead. A usual ${weekdayName(f.date)} finishes at ${pct(f.usual)}.`; }
        else if (lead <= 5 && f.usual > 0 && f.booked < f.usual * 0.65 && f.occupancy < 0.6) { change = -0.1; reason = `${left} ${plural} ${left === 1 ? 'is' : 'are'} still empty for ${longDay(f.date)}, ${lead === 1 ? 'tomorrow' : `${lead} days away`}. We are ${pct(f.booked)} booked against ${pct(f.usual)} on a usual ${weekdayName(f.date)}.`; }
        if (change && left > 0) ideas.push({ type, date: f.date, current, suggested: roundTo5(current * (1 + change)), reason, weight: Math.abs(change) * 10 + Math.abs(f.booked - f.usual) });
      }
    }
    ideas.sort((a, b) => b.weight - a.weight || a.date.localeCompare(b.date));
    db.tx(() => {
      db.run("DELETE FROM rate_suggestions WHERE property_id = ? AND status = 'pending'", property.id);
      let room = MAX_PENDING;
      for (const i of ideas) {
        if (!room || i.suggested === i.current) continue;
        const { changes } = db.run('INSERT OR IGNORE INTO rate_suggestions (id, property_id, room_type, date, current_minor, suggested_minor, reason, status, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
          `rat_${property.id}_${i.type}_${i.date}`, property.id, i.type, i.date, i.current, i.suggested, i.reason, 'pending', iso());
        if (changes) room -= 1;
      }
    });
  }

  function decide(property, id, status, actor) {
    return db.tx(() => {
      const s = db.get('SELECT * FROM rate_suggestions WHERE id = ? AND property_id = ?', id, property.id);
      if (!s) throw E.notFound('That rate suggestion');
      if (s.status !== 'pending') throw E.conflict('already_decided', `Someone has already ${s.status} this suggestion.`);
      if (status === 'accepted' && s.date < localDate(new Date(), property.timezone)) throw E.conflict('date_passed', 'That night has already passed.');
      db.run('UPDATE rate_suggestions SET status = ? WHERE id = ?', status, id);
      if (status === 'accepted') {
        db.run('INSERT INTO rates (property_id, room_type, date, rate_minor) VALUES (?,?,?,?) ON CONFLICT(property_id, room_type, date) DO UPDATE SET rate_minor = excluded.rate_minor', property.id, s.room_type, s.date, s.suggested_minor);
        ctx.log.activity(property.id, actor, `Changed the ${s.room_type} rate for ${longDay(s.date)} to ${ctx.stays.money(s.suggested_minor, property.currency)}`);
      }
      ctx.log.audit(actor, `rate.${status}`, `${cap(s.room_type)}, ${s.date}`, `${ctx.stays.money(s.current_minor, property.currency)} to ${ctx.stays.money(s.suggested_minor, property.currency)}`, property.id);
      return P.rateSuggestion({ ...s, status });
    });
  }

  function get(property, days) {
    const today = localDate(new Date(), property.timezone);
    const from = addDays(today, -days); const to = addDays(today, -1);
    const now = totals(property, from, to);
    const before = totals(property, addDays(from, -days), addDays(from, -1));
    const rooms = roomCount(property.id);
    const sold = soldPerNight(property.id, from, to);
    const revenue = new Map(db.all("SELECT date, SUM(amount_minor) AS n FROM folio_lines WHERE property_id = ? AND date BETWEEN ? AND ? AND category != 'payment' GROUP BY date", property.id, from, to).map((r) => [r.date, r.n]));
    refreshSuggestions(property);
    return {
      days, currency: property.currency,
      revenueMinor: now.revenueMinor, revenuePreviousMinor: before.revenueMinor, adrMinor: now.adrMinor, adrPreviousMinor: before.adrMinor,
      revparMinor: now.revparMinor, revparPreviousMinor: before.revparMinor, occupancy: now.occupancy, occupancyPrevious: before.occupancy,
      daily: [...sold].map(([date, n]) => ({ date, revenueMinor: revenue.get(date) ?? 0, occupancy: rooms ? round3(n / rooms) : 0 })),
      bySource: Object.entries(SOURCES).filter(([k]) => now.byCategory.has(k)).map(([k, source]) => ({ source, amountMinor: now.byCategory.get(k) })),
      forecast: forecast(property).map((f) => ({ date: f.date, occupancy: f.occupancy })),
      suggestions: db.all("SELECT * FROM rate_suggestions WHERE property_id = ? AND date >= ? ORDER BY status = 'pending' DESC, date, room_type LIMIT 30", property.id, today).map(P.rateSuggestion),
    };
  }
  return { get, totals, forecast, decide, refreshSuggestions };
};
const cap = (s) => s[0].toUpperCase() + s.slice(1);
