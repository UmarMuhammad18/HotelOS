'use strict';
const { lowerFirst } = require('../lib/text');
const P = require('./present');
const E = require('../lib/errors');
const { writeHandover } = require('../ai/handoverWriter');
const { newId } = require('../lib/ids');
const { iso, addDays, localDate, localHour, shiftAt, zoned, plusMinutes, longDay } = require('../lib/time');
const { ACTIVE } = require('../lib/enums');

module.exports = (ctx) => {
  const { db } = ctx;

  const shiftStart = (property, now) => {
    const today = localDate(now, property.timezone);
    const h = localHour(now, property.timezone);
    if (h < 6) return zoned(addDays(today, -1), '22:00', property.timezone);
    return zoned(today, h < 14 ? '06:00' : h < 22 ? '14:00' : '22:00', property.timezone);
  };

  function arrivalNote(g) {
    const prefs = Object.entries(JSON.parse(g.preferences)).slice(0, 2).map(([k, v]) => `${k.toLowerCase()} ${v}`);
    return g.accessibility ?? (g.notes || (prefs.length ? prefs.join(', ') : null));
  }

  function gather(property, now = new Date()) {
    const today = localDate(now, property.timezone);
    const lastDay = localHour(now, property.timezone) >= 20 ? addDays(today, 1) : today;
    const tasks = ctx.tasks.list(property, { status: 'active' }, {});
    const arrivals = db.all(`SELECT g.*, r.number AS room_number, s.check_in FROM stays s JOIN guests g ON g.id = s.guest_id LEFT JOIN rooms r ON r.id = s.room_id
      WHERE s.property_id = ? AND s.status = 'booked' AND s.check_in <= ? AND s.check_out > ? ORDER BY s.check_in, g.vip DESC, g.last_name`, property.id, lastDay, today)
      .map((g) => ({ guestName: `${g.first_name} ${g.last_name}`, vip: !!g.vip, roomNumber: g.room_number, note: arrivalNote(g), tomorrow: g.check_in > today }));

    const flags = [];
    for (const r of db.all(`SELECT DISTINCT r.number, t.title FROM tasks t JOIN rooms r ON r.id = t.room_id WHERE t.property_id = ? AND t.repeat_of IS NOT NULL AND t.created_at > ? ORDER BY t.created_at DESC LIMIT 4`, property.id, plusMinutes(now, -36 * 60))) {
      flags.push({ roomNumber: r.number, text: `Reported twice in a day (${lowerFirst(r.title)}). Worth a personal check that it is really fixed.` });
    }
    for (const r of db.all("SELECT r.number, g.first_name || ' ' || g.last_name AS name FROM tasks t LEFT JOIN rooms r ON r.id = t.room_id LEFT JOIN guests g ON g.id = t.guest_id WHERE t.property_id = ? AND t.issue = 'complaint' AND t.created_at > ? ORDER BY t.created_at DESC LIMIT 3", property.id, plusMinutes(now, -36 * 60))) {
      flags.push({ roomNumber: r.number, text: `${r.name ?? 'A guest'} was unhappy today, so please take extra care.` });
    }
    for (const r of db.all('SELECT number, note FROM rooms WHERE property_id = ? AND out_of_order = 1 ORDER BY number LIMIT 4', property.id)) {
      flags.push({ roomNumber: r.number, text: `Out of order${r.note ? `: ${r.note.replace(/\.$/, '').toLowerCase()}` : ''}. Do not sell it.` });
    }
    for (const r of db.all("SELECT r.number, g.first_name || ' ' || g.last_name AS name FROM stays s JOIN rooms r ON r.id = s.room_id JOIN guests g ON g.id = s.guest_id WHERE s.property_id = ? AND s.status = 'in_house' AND s.check_out < ? LIMIT 3", property.id, today)) {
      flags.push({ roomNumber: r.number, text: `${r.name} was due to leave before today and is still checked in.` });
    }
    return { tasks, arrivals, flags };
  }

  function present(r) {
    const snapshot = JSON.parse(r.snapshot);
    const ids = snapshot.taskIds;
    const rows = new Map(ids.length ? db.all(`${P.TASK_SQL} WHERE t.id IN (${ids.map(() => '?').join(',')})`, ...ids).map((t) => [t.id, P.task(t)]) : []);
    return {
      id: r.id, shift: r.shift, createdAt: r.created_at, createdBy: r.created_by, narrative: r.narrative, note: r.note,
      openTasks: ids.map((id) => rows.get(id)).filter(Boolean), arrivals: snapshot.arrivals, flags: snapshot.flags,
      acknowledgedBy: db.all('SELECT name, at FROM handover_acks WHERE handover_id = ? ORDER BY at', r.id),
    };
  }
  const find = (property, id) => {
    const r = db.get('SELECT * FROM handovers WHERE id = ? AND property_id = ?', id, property.id);
    if (!r) throw E.notFound('That handover');
    return r;
  };

  return {
    gather,
    list: (property) => db.all('SELECT * FROM handovers WHERE property_id = ? ORDER BY created_at DESC LIMIT 20', property.id).map(present),
    create(property, note, actor, at = new Date()) {
      return db.tx(() => {
        const { tasks, arrivals, flags } = gather(property, at);
        const o = ctx.overview.get(property);
        const since = iso(shiftStart(property, at));
        const shift = shiftAt(at, property.timezone);
        const narrative = writeHandover({
          shift, now: at, tomorrowName: longDay(addDays(localDate(at, property.timezone), 1)), occupied: o.occupancy.occupied, total: o.occupancy.total, tasks, arrivals, flags,
          doneThisShift: db.get("SELECT COUNT(*) AS n FROM tasks WHERE property_id = ? AND status = 'done' AND completed_at >= ?", property.id, since).n,
          medianMinutes: ctx.overview.median(property.id, since, iso(at)), rooms: o.rooms, suggestions: o.pendingSuggestions, unread: o.unreadMessages,
        });
        const id = newId('hnd');
        db.insert('handovers', { id, property_id: property.id, shift, created_by: actor.name, narrative, note: note ?? null, snapshot: JSON.stringify({ taskIds: tasks.map((t) => t.id), arrivals: arrivals.map(({ tomorrow, ...a }) => a), flags }), created_at: iso(at) });
        ctx.log.activity(property.id, actor, `Wrote the ${shift} handover`);
        ctx.notify.users(ctx.people.usersAt(property.id).filter((u) => u.id !== actor.id && ctx.people.onShift(u, property)).map((u) => u.id), property.id,
          { title: 'New shift handover', body: `${actor.name} handed over the ${shift} shift.`, kind: 'info', link: '/app/handover' });
        return present(find(property, id));
      });
    },
    acknowledge(property, id, user) {
      find(property, id);
      db.run('INSERT OR IGNORE INTO handover_acks (handover_id, user_id, name, at) VALUES (?,?,?,?)', id, user.id, user.name, iso());
      return present(find(property, id));
    },
    ACTIVE,
  };
};
