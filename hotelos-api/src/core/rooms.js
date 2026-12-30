'use strict';
const P = require('./present');
const E = require('../lib/errors');
const { iso, localDate } = require('../lib/time');
const { ACTIVE } = require('../lib/enums');

const HK_WORDS = { dirty: 'Marked as dirty', cleaning: 'Started cleaning', clean: 'Finished cleaning', inspected: 'Inspected' };

module.exports = (ctx) => {
  const { db } = ctx;
  const today = (property) => localDate(new Date(), property.timezone);
  const get = (property, id) => {
    const t = today(property);
    const r = db.get(`${P.ROOM_SQL} WHERE r.id = ? AND r.property_id = ?`, t, t, t, id, property.id);
    if (!r) throw E.notFound('That room');
    return P.room(r);
  };
  function announce(roomId) {
    db.afterCommit(() => {
      const r = db.get('SELECT property_id FROM rooms WHERE id = ?', roomId);
      if (!r) return;
      ctx.hub.staff(r.property_id, { type: 'room.updated', room: get(ctx.people.getProperty(r.property_id), roomId) });
    });
  }

  function setHousekeeping(property, id, housekeeping, actor) {
    const now = iso();
    const finished = housekeeping === 'clean' || housekeeping === 'inspected';
    const room = db.get('SELECT number, housekeeping FROM rooms WHERE id = ?', id);
    if (room.housekeeping === housekeeping) return;
    db.run('UPDATE rooms SET housekeeping = ?, last_cleaned_at = CASE WHEN ? THEN ? ELSE last_cleaned_at END, touched_at = CASE WHEN ? THEN touched_at ELSE ? END WHERE id = ?',
      housekeeping, finished && !(room.housekeeping === 'clean' && housekeeping === 'inspected') ? 1 : 0, now, actor.simulated ? 1 : 0, now, id);
    ctx.log.activity(property.id, actor, HK_WORDS[housekeeping], room.number);
    announce(id);
  }

  function update(property, id, patch, actor) {
    return db.tx(() => {
      const room = get(property, id);
      if (patch.outOfOrder && room.occupied) throw E.conflict('room_occupied', `Room ${room.number} has a guest in it. Check them out or move them before closing the room.`);
      if (patch.housekeeping) {
        setHousekeeping(property, id, patch.housekeeping, actor);
        const turnover = db.all(`SELECT id, status FROM tasks WHERE room_id = ? AND issue = 'turnover' AND status IN ${ACTIVE}`, id);
        for (const t of turnover) {
          if (patch.housekeeping === 'cleaning' && t.status !== 'in_progress') ctx.tasks.update(property, t.id, { status: 'in_progress' }, actor);
          if (patch.housekeeping === 'clean' || patch.housekeeping === 'inspected') ctx.tasks.update(property, t.id, { status: 'done' }, actor);
        }
      }
      const set = {};
      if (patch.outOfOrder !== undefined && patch.outOfOrder !== room.outOfOrder) {
        set.out_of_order = patch.outOfOrder ? 1 : 0;
        ctx.log.activity(property.id, actor, patch.outOfOrder ? 'Took the room out of order' : 'Put the room back in order', room.number);
        ctx.log.audit(actor, patch.outOfOrder ? 'room.closed' : 'room.reopened', `Room ${room.number}`, patch.note ?? null, property.id);
      }
      if (patch.doNotDisturb !== undefined && patch.doNotDisturb !== room.doNotDisturb) {
        if (patch.doNotDisturb && !room.occupied) throw E.conflict('room_vacant', `Room ${room.number} is empty, so there is no one to disturb.`);
        set.do_not_disturb = patch.doNotDisturb ? 1 : 0;
      }
      if (patch.note !== undefined && patch.note !== room.note) set.note = patch.note;
      if (Object.keys(set).length) {
        if (!actor.simulated) set.touched_at = iso();
        db.update('rooms', id, set);
        announce(id);
      }
      return get(property, id);
    });
  }

  return {
    get, announce, update, setHousekeeping, today,
    list(property) {
      const t = today(property);
      return db.all(`${P.ROOM_SQL} WHERE r.property_id = ? ORDER BY r.floor, LENGTH(r.number), r.number`, t, t, t, property.id).map(P.room);
    },
    byNumber: (propertyId, number) => db.get('SELECT * FROM rooms WHERE property_id = ? AND number = ? COLLATE NOCASE', propertyId, String(number)),
  };
};
