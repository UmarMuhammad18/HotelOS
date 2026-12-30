'use strict';
/** Every number a manager sees is worked out here from stored rows. */
const P = require('./present');
const { iso, localDate, addDays, zoned } = require('../lib/time');
const { ACTIVE, DEPARTMENTS } = require('../lib/enums');

const MINUTES_PER_ROUTED = 4;
const MINUTES_PER_HANDOVER = 20;
const HOURS_METHOD = `${MINUTES_PER_ROUTED} minutes for each request HotelOS sent straight to a team, plus ${MINUTES_PER_HANDOVER} minutes for each handover it wrote. These are our assumptions: time a few of your own and compare.`;

const ISSUE_LABELS = (() => {
  const labels = { towels: 'Towels', bedding: 'Pillows and bedding', toiletries: 'Toiletries', cot: 'Cots and extra beds', room_items: 'Room supplies', cleaning: 'Room cleaning', reclean: 'Rooms not clean enough', skip_cleaning: 'Skip cleaning', spill: 'Spills', pests: 'Pests', noise: 'Noise', theft: 'Theft', smoking: 'Smoking', key: 'Room keys', late_checkout: 'Late checkout', extend: 'Longer stays', wake_up: 'Wake-up calls', luggage: 'Luggage', room_move: 'Room moves', restaurant: 'Table bookings', room_service: 'Room service', ice: 'Ice', taxi: 'Taxis', concierge: 'Concierge', spa: 'Spa bookings', accessibility: 'Accessibility', bill: 'Billing', parking: 'Parking', lost_property: 'Lost property', complaint: 'Complaints', other_fault: 'Other faults' };
  for (const [k, d] of Object.entries(require('../ai/classify').DEVICES)) labels[k] = d.label;
  return labels;
})();

const medianOf = (values) => {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return Math.round((s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2) * 10) / 10;
};
const ratio = (a, b) => (b ? Math.round((a / b) * 1000) / 1000 : null);

module.exports = (ctx) => {
  const { db } = ctx;
  // Room turnovers are planned work that waits for checkout, so they are left out of response times.
  const RESPONSE = "status = 'done' AND source != 'system' AND issue != 'predicted'";
  const MIN = '(julianday(completed_at) - julianday(created_at)) * 1440';
  const durations = (propertyId, from, to, extra = '') => db.all(`SELECT ${MIN} AS m FROM tasks WHERE property_id = ? AND completed_at >= ? AND completed_at < ? AND ${RESPONSE} ${extra}`, propertyId, from, to).map((r) => r.m);
  const median = (propertyId, from, to, extra) => { const m = medianOf(durations(propertyId, from, to, extra)); return m === null ? null : Math.round(m); };
  /** The last N calendar days at the hotel, today included. */
  const windowOf = (property, days) => {
    const today = localDate(new Date(), property.timezone);
    const start = addDays(today, 1 - days);
    return { today, start, from: iso(zoned(start, '00:00', property.timezone)), to: iso(zoned(addDays(today, 1), '00:00', property.timezone)), previousFrom: iso(zoned(addDays(start, -days), '00:00', property.timezone)) };
  };

  function get(property) {
    const w = windowOf(property, 1);
    const now = iso();
    const s = db.get(`SELECT
        SUM(status = 'in_house') AS occupied,
        SUM(check_in = ?1 AND status != 'cancelled') AS arrivals, SUM(check_in = ?1 AND status IN ('in_house','departed')) AS arrived,
        SUM((check_out = ?1 AND status IN ('in_house','departed')) OR (status = 'in_house' AND check_out < ?1)) AS departures, SUM(check_out = ?1 AND status = 'departed') AS departed
      FROM stays WHERE property_id = ?2 AND (status = 'in_house' OR check_in = ?1 OR check_out = ?1)`, w.today, property.id);
    const r = db.get(`SELECT COUNT(*) AS total, SUM(out_of_order) AS ooo, SUM(NOT out_of_order AND housekeeping = 'dirty') AS dirty, SUM(NOT out_of_order AND housekeeping = 'cleaning') AS cleaning,
        SUM(NOT out_of_order AND housekeeping IN ('clean','inspected') AND NOT EXISTS (SELECT 1 FROM stays WHERE room_id = rooms.id AND status = 'in_house')) AS ready
      FROM rooms WHERE property_id = ?`, property.id);
    const t = db.get(`SELECT COUNT(*) AS active, SUM(due_at < ?) AS overdue, SUM(priority = 'emergency') AS emergency FROM tasks WHERE property_id = ? AND status IN ${ACTIVE}`, now, property.id);
    const done = db.get("SELECT COUNT(*) AS n FROM tasks WHERE property_id = ? AND status = 'done' AND completed_at >= ?", property.id, w.from).n;
    return {
      property,
      occupancy: { occupied: s.occupied ?? 0, total: r.total },
      arrivals: { expected: s.arrivals ?? 0, checkedIn: s.arrived ?? 0 }, departures: { expected: s.departures ?? 0, checkedOut: s.departed ?? 0 },
      rooms: { ready: r.ready ?? 0, dirty: r.dirty ?? 0, cleaning: r.cleaning ?? 0, outOfOrder: r.ooo ?? 0 },
      tasks: { active: t.active, overdue: t.overdue ?? 0, emergency: t.emergency ?? 0, doneToday: done, medianMinutesToday: median(property.id, w.from, w.to) },
      needsAttention: db.all(`${P.TASK_SQL} WHERE t.property_id = ?1 AND t.status IN ${ACTIVE} AND (t.priority IN ('emergency','high') OR t.due_at < ?2)
        ORDER BY t.priority = 'emergency' DESC, t.due_at < ?2 DESC, t.priority = 'high' DESC, t.due_at LIMIT 8`, property.id, now).map(P.task),
      nextArrivals: ctx.guests.list(property, { status: 'arriving' }).slice(0, 6),
      pendingSuggestions: ctx.suggestions.pendingCount(property.id), unreadMessages: ctx.inbox.unreadCount(property.id),
    };
  }

  const onTime = (propertyId, from, to, extra = '') => {
    const r = db.get(`SELECT COUNT(*) AS n, SUM(completed_at <= due_at) AS ok FROM tasks WHERE property_id = ? AND status = 'done' AND due_at IS NOT NULL AND completed_at >= ? AND completed_at < ? ${extra}`, propertyId, from, to);
    return ratio(r.ok ?? 0, r.n);
  };

  function insights(property, days) {
    const w = windowOf(property, days);
    const id = property.id;
    const done = (from, to) => db.get("SELECT COUNT(*) AS n FROM tasks WHERE property_id = ? AND status = 'done' AND completed_at >= ? AND completed_at < ?", id, from, to).n;
    const created = (extra) => db.get(`SELECT COUNT(*) AS n FROM tasks WHERE property_id = ? AND created_at >= ? AND created_at < ? AND ${extra}`, id, w.from, w.to).n;

    const perDay = new Map();
    for (const { completed_at: at } of db.all("SELECT completed_at FROM tasks WHERE property_id = ? AND status = 'done' AND completed_at >= ? AND completed_at < ?", id, w.from, w.to)) {
      const d = localDate(at, property.timezone);
      perDay.set(d, (perDay.get(d) ?? 0) + 1);
    }
    const doneBy = new Map(db.all("SELECT department, COUNT(*) AS n FROM tasks WHERE property_id = ? AND status = 'done' AND completed_at >= ? AND completed_at < ? GROUP BY department", id, w.from, w.to).map((r) => [r.department, r.n]));
    const activeBy = new Map(db.all(`SELECT department, COUNT(*) AS n FROM tasks WHERE property_id = ? AND status IN ${ACTIVE} GROUP BY department`, id).map((r) => [r.department, r.n]));
    const routedAutomatically = created('auto_routed = 1');
    const handovers = db.get('SELECT COUNT(*) AS n FROM handovers WHERE property_id = ? AND created_at >= ? AND created_at < ?', id, w.from, w.to).n;

    return {
      days,
      tasksDone: done(w.from, w.to), tasksDonePrevious: done(w.previousFrom, w.from),
      medianMinutes: median(id, w.from, w.to), medianMinutesPrevious: median(id, w.previousFrom, w.from),
      onTimeRate: onTime(id, w.from, w.to), onTimeRatePrevious: onTime(id, w.previousFrom, w.from),
      repeatIssuesCaught: created('repeat_of IS NOT NULL'),
      emergencies: created("priority = 'emergency'"),
      emergencyMedianMinutes: median(id, w.from, w.to, "AND priority = 'emergency'") ?? null,
      routedAutomatically,
      estimatedHoursSaved: Math.round(((routedAutomatically * MINUTES_PER_ROUTED + handovers * MINUTES_PER_HANDOVER) / 60) * 10) / 10,
      hoursSavedMethod: HOURS_METHOD,
      daily: Array.from({ length: days }, (_, i) => { const date = addDays(w.start, i); return { date, value: perDay.get(date) ?? 0 }; }),
      byDepartment: DEPARTMENTS.filter((d) => doneBy.has(d) || activeBy.has(d)).map((department) => ({
        department, done: doneBy.get(department) ?? 0, active: activeBy.get(department) ?? 0,
        medianMinutes: median(id, w.from, w.to, `AND department = '${department}'`), onTimeRate: onTime(id, w.from, w.to, `AND department = '${department}'`),
      })).sort((a, b) => b.done - a.done),
      topIssues: db.all(`SELECT CASE WHEN instr(issue, ':') THEN substr(issue, 1, instr(issue, ':') - 1) ELSE issue END AS kind, COUNT(*) AS n FROM tasks WHERE property_id = ? AND created_at >= ? AND created_at < ? AND status != 'cancelled' AND source IN ('guest','staff','system')
          AND issue NOT IN ('turnover','other','predicted','follow_up') AND issue NOT LIKE 'emergency%' GROUP BY kind ORDER BY n DESC, kind LIMIT 8`, id, w.from, w.to)
        .map((r) => ({ label: ISSUE_LABELS[r.kind] ?? 'Other requests', count: r.n })),
      problemRooms: db.all(`SELECT r.number, COUNT(*) AS n, (SELECT title FROM tasks x WHERE x.room_id = r.id AND x.department = 'maintenance' AND x.created_at < ?3 ORDER BY x.created_at DESC LIMIT 1) AS last
          FROM tasks t JOIN rooms r ON r.id = t.room_id WHERE t.property_id = ?1 AND t.department = 'maintenance' AND t.status != 'cancelled' AND t.created_at >= ?2 AND t.created_at < ?3
          GROUP BY r.id HAVING n >= 2 ORDER BY n DESC, r.number LIMIT 8`, id, w.from, w.to).map((r) => ({ roomNumber: r.number, count: r.n, lastIssue: r.last })),
    };
  }

  function portfolio(user, days) {
    const properties = ctx.people.propertiesFor(user);
    return {
      days, currency: properties[0]?.currency ?? 'GBP',
      properties: properties.map((property) => {
        const w = windowOf(property, days);
        const k = ctx.revenue.totals(property, addDays(w.today, -days), addDays(w.today, -1));
        const t = db.get(`SELECT COUNT(*) AS active, SUM(due_at < ?) AS overdue FROM tasks WHERE property_id = ? AND status IN ${ACTIVE}`, iso(), property.id);
        const avg = db.get('SELECT AVG(rating) AS a FROM reviews WHERE property_id = ? AND created_at >= ?', property.id, w.from).a;
        return {
          property, occupancy: k.occupancy, revparMinor: k.revparMinor, revenueMinor: k.revenueMinor, activeTasks: t.active, overdueTasks: t.overdue ?? 0,
          medianMinutes: median(property.id, w.from, w.to), reviewAverage: avg === null ? null : Math.round(avg * 10) / 10,
        };
      }),
    };
  }
  return { get, insights, portfolio, median, medianOf };
};
