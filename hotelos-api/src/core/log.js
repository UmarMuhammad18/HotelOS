'use strict';
/** Activity feed (what happened on the floor) and audit log (who changed something sensitive). */
const P = require('./present');
const { newId } = require('../lib/ids');
const { iso } = require('../lib/time');

module.exports = (ctx) => {
  const { db } = ctx;
  return {
    activity(propertyId, actor, text, roomNumber = null, at = iso()) {
      const row = { id: newId('act'), property_id: propertyId, actor: actor.name, actor_kind: actor.kind, text, room_number: roomNumber, created_at: at };
      db.insert('activity', row);
      db.afterCommit(() => ctx.hub.staff(propertyId, { type: 'activity', activity: P.activity(row) }));
    },
    audit(actor, action, target, detail = null, propertyId = null) {
      const orgId = actor.orgId ?? (propertyId && db.get('SELECT org_id FROM properties WHERE id = ?', propertyId)?.org_id);
      if (!orgId) return;
      db.insert('audit', { id: newId('aud'), org_id: orgId, property_id: propertyId, actor: actor.name, action, target, detail, created_at: iso() });
    },
    listActivity: (propertyId, limit) => db.all('SELECT * FROM activity WHERE property_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?', propertyId, limit).map(P.activity),
    /** Admins see the organisation. Managers see entries about the hotel they have open. */
    listAudit: (user, propertyId, limit) => (user.role === 'admin'
      ? db.all('SELECT * FROM audit WHERE org_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?', user.org_id, limit)
      : db.all('SELECT * FROM audit WHERE org_id = ? AND property_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?', user.org_id, propertyId, limit)).map(P.auditEntry),
  };
};
