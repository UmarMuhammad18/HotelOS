'use strict';
const P = require('./present');
const E = require('../lib/errors');
const { iso, addDays } = require('../lib/time');
const { ACTIVE } = require('../lib/enums');

const CURRENT_STAY = `(SELECT id FROM stays WHERE guest_id = g.id AND status != 'cancelled'
  ORDER BY CASE status WHEN 'in_house' THEN 0 WHEN 'booked' THEN 1 ELSE 2 END, CASE WHEN status = 'booked' THEN check_in END, check_in DESC LIMIT 1)`;

module.exports = (ctx) => {
  const { db } = ctx;
  const COUNTS = `(SELECT COUNT(*) FROM tasks t WHERE t.guest_id = g.id AND t.status IN ${ACTIVE}) AS open_tasks,
    (SELECT COUNT(*) FROM stays x WHERE x.guest_id = g.id AND x.status IN ('in_house','departed')) AS stay_count`;
  const summary = (g, stayRow) => ({
    id: g.id, name: `${g.first_name} ${g.last_name}`, vip: !!g.vip, loyaltyTier: g.loyalty_tier,
    stay: stayRow ? P.stay(stayRow) : null, openTasks: g.open_tasks, stayCount: g.stay_count,
  });

  function list(property, { status = 'in_house', q = '' }) {
    const today = ctx.rooms.today(property);
    const args = [property.id];
    let from = 'FROM guests g'; let where = 'g.property_id = ? AND g.anonymised_at IS NULL'; let order = 'g.last_name, g.first_name'; let stayId = CURRENT_STAY;
    if (status !== 'all') {
      from = 'FROM stays s JOIN guests g ON g.id = s.guest_id';
      where = 's.property_id = ? AND g.anonymised_at IS NULL';
      stayId = 's.id';
      if (status === 'in_house') { where += " AND s.status = 'in_house'"; order = 'g.vip DESC, g.last_name'; }
      if (status === 'arriving') { where += " AND s.status = 'booked' AND s.check_in <= ? AND s.check_out > ?"; args.push(today, today); order = 'g.vip DESC, g.last_name'; }
      if (status === 'departed') { where += " AND s.status = 'departed' AND s.check_out >= ?"; args.push(addDays(today, -7)); order = 's.checked_out_at DESC'; }
    }
    if (q) {
      const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
      where += ` AND (g.first_name || ' ' || g.last_name LIKE ? ESCAPE '\\' OR g.email LIKE ? ESCAPE '\\' OR EXISTS (
        SELECT 1 FROM stays z LEFT JOIN rooms r ON r.id = z.room_id WHERE z.guest_id = g.id AND (z.booking_ref LIKE ? ESCAPE '\\' OR (r.number = ? AND z.status = 'in_house'))))`;
      args.push(like, like, like, q);
    }
    const rows = db.all(`SELECT g.*, ${COUNTS}, ${stayId} AS stay_id ${from} WHERE ${where} ORDER BY ${order} LIMIT 200`, ...args);
    return rows.map((g) => summary(g, g.stay_id ? ctx.stays.row(g.stay_id) : null));
  }

  const find = (property, id) => {
    const g = db.get(`SELECT g.*, ${COUNTS}, ${CURRENT_STAY} AS stay_id FROM guests g WHERE g.id = ? AND g.property_id = ?`, id, property.id);
    if (!g) throw E.notFound('That guest');
    return g;
  };

  function get(property, id) {
    const g = find(property, id);
    return {
      ...summary(g, g.stay_id ? ctx.stays.row(g.stay_id) : null),
      email: g.email, phone: g.phone, language: g.language, notes: g.notes, accessibility: g.accessibility, preferences: JSON.parse(g.preferences),
      stays: db.all(`${P.STAY_SQL} WHERE s.guest_id = ? ORDER BY s.check_in DESC`, id).map(P.stay),
      tasks: ctx.tasks.forGuest(id),
      suggestions: db.all(`${P.SUGGESTION_SQL} WHERE x.guest_id = ? ORDER BY x.status = 'pending' DESC, x.created_at DESC LIMIT 30`, id).map(P.suggestion),
    };
  }

  function update(property, id, patch, actor) {
    return db.tx(() => {
      const g = find(property, id);
      const set = {};
      if (patch.vip !== undefined) set.vip = patch.vip ? 1 : 0;
      if (patch.notes !== undefined) set.notes = patch.notes ?? '';
      if (patch.accessibility !== undefined) set.accessibility = patch.accessibility;
      if (patch.preferences !== undefined) set.preferences = JSON.stringify(patch.preferences);
      if (patch.language !== undefined) set.language = patch.language;
      db.update('guests', id, set);
      if (actor.kind === 'staff' && Object.keys(patch).length) ctx.log.audit(actor, 'guest.updated', `Guest ${id}`, `Changed: ${Object.keys(patch).join(', ')}`, property.id);
      const stay = g.stay_id && ctx.stays.row(g.stay_id);
      if (patch.preferences && stay && (stay.status === 'in_house' || stay.status === 'booked')) ctx.suggestions.refreshForStay(property, stay.id);
      if (stay?.room_id && stay.status === 'in_house') ctx.rooms.announce(stay.room_id);
      return get(property, id);
    });
  }

  /** Everything held about one person, for a subject access request. */
  function exportData(property, id, actor) {
    const g = find(property, id);
    const stays = db.all(`${P.STAY_SQL} WHERE s.guest_id = ? ORDER BY s.check_in`, id);
    ctx.log.audit(actor, 'guest.exported', `Guest ${id}`, null, property.id);
    return {
      exportedAt: iso(), hotel: property.name,
      guest: { id: g.id, firstName: g.first_name, lastName: g.last_name, email: g.email, phone: g.phone, language: g.language, vip: !!g.vip, loyaltyTier: g.loyalty_tier, notes: g.notes, accessibility: g.accessibility, preferences: JSON.parse(g.preferences), createdAt: g.created_at },
      stays: stays.map((s) => ({
        ...P.stay(s), source: s.source, checkedInAt: s.checked_in_at, checkedOutAt: s.checked_out_at,
        folio: ctx.stays.folio(s.id, property.currency),
        messages: db.all('SELECT * FROM messages WHERE stay_id = ? ORDER BY created_at, rowid', s.id).map(P.message),
        offers: ctx.stays.offers(s.id),
        review: ((r) => (r ? P.review(r) : null))(db.get('SELECT * FROM reviews WHERE stay_id = ?', s.id)),
      })),
      requests: db.all(`${P.TASK_SQL} WHERE t.guest_id = ? ORDER BY t.created_at`, id).map((t) => ({
        ...P.task(t), originalText: t.guest_text, events: db.all('SELECT * FROM task_events WHERE task_id = ? ORDER BY created_at, rowid', t.id).map(P.taskEvent),
      })),
      suggestions: db.all(`${P.SUGGESTION_SQL} WHERE x.guest_id = ?`, id).map(P.suggestion),
    };
  }

  /** Removes the person and keeps the numbers: nights, revenue and task timings stay for reporting. */
  function anonymise(property, id, actor) {
    db.tx(() => {
      const g = find(property, id);
      if (db.get("SELECT 1 FROM stays WHERE guest_id = ? AND status IN ('in_house','booked')", id)) throw E.conflict('stay_active', 'This guest has a current or upcoming stay. Check them out or cancel the booking first.');
      const full = `${g.first_name} ${g.last_name}`;
      const stayIds = db.all('SELECT id FROM stays WHERE guest_id = ?', id).map((s) => s.id);
      db.run("UPDATE guests SET first_name = 'Former', last_name = 'guest', email = NULL, phone = NULL, notes = '', accessibility = NULL, preferences = '{}', vip = 0, anonymised_at = ? WHERE id = ?", iso(), id);
      for (const s of stayIds) {
        db.run('DELETE FROM messages WHERE stay_id = ?', s);
        db.run('DELETE FROM push_tokens WHERE stay_id = ?', s);
        db.run("UPDATE reviews SET guest_name = 'Former guest' WHERE stay_id = ?", s);
      }
      db.run("DELETE FROM task_events WHERE kind = 'note' AND task_id IN (SELECT id FROM tasks WHERE guest_id = ?)", id);
      db.run("UPDATE tasks SET description = '', guest_text = CASE WHEN guest_text IS NULL THEN NULL ELSE '' END WHERE guest_id = ?", id);
      db.run('DELETE FROM suggestions WHERE guest_id = ?', id);
      const swap = (table, column, where, arg) => {
        db.run(`UPDATE ${table} SET ${column} = replace(${column}, ?, 'a former guest') WHERE ${where} AND ${column} LIKE '%' || ? || '%'`, full, arg, full);
      };
      swap('task_events', 'text', 'task_id IN (SELECT id FROM tasks WHERE property_id = ?)', property.id);
      swap('task_events', 'actor', 'task_id IN (SELECT id FROM tasks WHERE property_id = ?)', property.id);
      swap('tasks', 'title', 'property_id = ?', property.id);
      swap('tasks', 'description', 'property_id = ?', property.id);
      for (const c of ['title', 'body']) swap('notifications', c, 'property_id = ?', property.id);
      for (const c of ['actor', 'text']) swap('activity', c, 'property_id = ?', property.id);
      for (const c of ['narrative', 'note', 'snapshot']) swap('handovers', c, 'property_id = ?', property.id);
      ctx.log.audit(actor, 'guest.anonymised', `Guest ${id}`, null, property.id);
      db.afterCommit(() => { stayIds.forEach((s) => ctx.hub.closeStay(s)); ctx.advisor.forget(id).catch(() => {}); });
    });
  }

  return { list, get, update, find, summary, exportData, anonymise };
};
