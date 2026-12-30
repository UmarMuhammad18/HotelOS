'use strict';
const P = require('./present');
const E = require('../lib/errors');
const { predict } = require('../ai/predictor');
const { newId } = require('../lib/ids');
const { iso } = require('../lib/time');

module.exports = (ctx) => {
  const { db } = ctx;
  const row = (id) => db.get(`${P.SUGGESTION_SQL} WHERE x.id = ?`, id);
  const announce = (id) => db.afterCommit(() => { const r = row(id); if (r) ctx.hub.staff(r.property_id, { type: 'suggestion.updated', suggestion: P.suggestion(r) }); });

  /** Looks at one stay again. New ideas are added, decided ones are never asked twice. */
  function refreshForStay(property, stayId) {
    const stay = ctx.stays.row(stayId);
    const g = db.get('SELECT * FROM guests WHERE id = ?', stay.guest_id);
    if (g.anonymised_at) return 0;
    const past = db.all("SELECT id FROM stays WHERE guest_id = ? AND status = 'departed' AND id != ? ORDER BY check_in DESC", g.id, stayId).map((s) => s.id);
    const last = past[0];
    const ideas = predict({
      firstName: g.first_name, preferences: JSON.parse(g.preferences), accessibility: g.accessibility, stayCount: past.length, nights: P.nightsOf(stay.check_in, stay.check_out), inHouse: stay.status === 'in_house',
      thisStay: new Set(db.all('SELECT DISTINCT issue FROM tasks WHERE stay_id = ?', stayId).map((t) => t.issue)),
      history: db.all("SELECT issue, stay_id FROM tasks WHERE guest_id = ? AND stay_id IS NOT NULL AND stay_id != ? AND source IN ('guest','staff')", g.id, stayId),
      lastStayFaults: last ? db.all("SELECT title FROM tasks WHERE stay_id = ? AND department = 'maintenance' AND source = 'guest'", last).map((t) => t.title) : [],
      lastRating: last ? db.get('SELECT rating FROM reviews WHERE stay_id = ?', last)?.rating ?? null : null,
    });
    let added = 0;
    db.tx(() => {
      for (const idea of ideas) {
        const known = db.get('SELECT * FROM suggestions WHERE stay_id = ? AND rule = ?', stayId, idea.rule);
        if (known) {
          if (known.status === 'pending' && known.title !== idea.title) { db.run('UPDATE suggestions SET title = ?, reason = ? WHERE id = ?', idea.title, idea.reason, known.id); announce(known.id); }
          continue;
        }
        const id = newId('sug');
        db.insert('suggestions', { id, property_id: property.id, guest_id: g.id, stay_id: stayId, ...idea, status: 'pending', created_at: iso() });
        announce(id);
        added += 1;
      }
      // A preference that has gone takes its suggestion with it.
      for (const s of db.all("SELECT id, rule FROM suggestions WHERE stay_id = ? AND status = 'pending'", stayId)) {
        if (!ideas.some((i) => i.rule === s.rule)) db.run("UPDATE suggestions SET status = 'dismissed', decided_at = ? WHERE id = ?", iso(), s.id);
      }
    });
    return added;
  }

  const pending = (property, id) => {
    const r = row(id);
    if (!r || r.property_id !== property.id) throw E.notFound('That suggestion');
    if (r.status !== 'pending') throw E.conflict('already_decided', `Someone has already ${r.status} this suggestion.`);
    return r;
  };
  return {
    refreshForStay,
    refreshArrivals(property) {
      const today = ctx.rooms.today(property);
      for (const s of db.all("SELECT id FROM stays WHERE property_id = ? AND status = 'booked' AND check_in = ?", property.id, today)) refreshForStay(property, s.id);
    },
    list: (property, status) => db.all(`${P.SUGGESTION_SQL} WHERE x.property_id = ? ${status === 'all' ? '' : 'AND x.status = ?'} ORDER BY COALESCE(g.vip, 0) DESC, x.created_at DESC, x.rowid LIMIT 100`, ...(status === 'all' ? [property.id] : [property.id, status])).map(P.suggestion),
    pendingCount: (propertyId) => db.get("SELECT COUNT(*) AS n FROM suggestions WHERE property_id = ? AND status = 'pending'", propertyId).n,
    accept(property, id, actor) {
      return db.tx(() => {
        const s = pending(property, id);
        const task = ctx.tasks.create(property, {
          title: s.title, description: s.reason, department: s.department, priority: 'normal', issue: 'predicted', source: 'predicted', stayId: s.stay_id, guestId: s.guest_id,
          createdText: `Suggested by HotelOS, accepted by ${actor.name}`, activityText: `Accepted a suggestion: ${s.title}`,
        }, actor);
        db.run("UPDATE suggestions SET status = 'accepted', task_id = ?, decided_at = ? WHERE id = ?", task.id, iso(), id);
        announce(id);
        return { suggestion: P.suggestion(row(id)), task };
      });
    },
    dismiss(property, id) {
      return db.tx(() => {
        pending(property, id);
        db.run("UPDATE suggestions SET status = 'dismissed', decided_at = ? WHERE id = ?", iso(), id);
        announce(id);
        return { suggestion: P.suggestion(row(id)) };
      });
    },
  };
};
