'use strict';
/** In-app notifications and Expo push. A failed push never fails the request that caused it. */
const P = require('./present');
const { newId } = require('../lib/ids');
const { iso } = require('../lib/time');

const EXPO_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_TOKEN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,}\]$/;

module.exports = (ctx) => {
  const { db, config } = ctx;

  async function push(tokens, { title, body, link, urgent }) {
    if (!config.pushEnabled || !tokens.length) return;
    for (let i = 0; i < tokens.length; i += 100) {
      const batch = tokens.slice(i, i + 100);
      try {
        const res = await ctx.fetch(EXPO_URL, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, signal: AbortSignal.timeout(5000),
          body: JSON.stringify(batch.map((to) => ({ to, title, body: body.slice(0, 180), sound: 'default', priority: urgent ? 'high' : 'default', data: { link } }))),
        });
        const tickets = (await res.json().catch(() => null))?.data;
        if (Array.isArray(tickets)) {
          tickets.forEach((t, n) => { if (t?.details?.error === 'DeviceNotRegistered') db.run('DELETE FROM push_tokens WHERE token = ?', batch[n]); });
        }
      } catch (err) { ctx.logger.warn('Push delivery failed', err.message); }
    }
  }
  const later = (tokens, note) => db.afterCommit(() => { push(tokens, note).catch(() => {}); });

  /** Saves one notification per person, sends it live, and optionally pushes to their phones. */
  function users(userIds, propertyId, { title, body, kind, link = null }, { sendPush = false, urgent = false } = {}) {
    const ids = [...new Set(userIds)];
    for (const userId of ids) {
      const row = { id: newId('ntf'), user_id: userId, property_id: propertyId, title, body, kind, link, read: 0, created_at: iso() };
      db.insert('notifications', row);
      db.afterCommit(() => ctx.hub.user(userId, propertyId, { type: 'notification', notification: P.notification(row) }));
    }
    if (sendPush && ids.length) {
      later(db.all(`SELECT token FROM push_tokens WHERE user_id IN (${ids.map(() => '?').join(',')})`, ...ids).map((r) => r.token), { title, body, link, urgent });
    }
  }
  const guest = (stayId, note) => later(db.all('SELECT token FROM push_tokens WHERE stay_id = ?', stayId).map((r) => r.token), note);

  /** People in these departments: those on shift if anyone is, otherwise everyone, so nothing goes unseen. */
  function peopleIn(property, departments, { managers = false, everyone = false } = {}) {
    const all = ctx.people.usersAt(property.id);
    const inDept = all.filter((u) => u.role === 'staff' && departments.includes(u.department));
    const picked = [];
    for (const d of departments) {
      const team = inDept.filter((u) => u.department === d);
      const on = team.filter((u) => ctx.people.onShift(u, property));
      picked.push(...(everyone || !on.length ? team : on));
    }
    if (managers || !picked.length) picked.push(...all.filter((u) => u.role === 'manager' || (managers === 'all' && u.role === 'admin')));
    if (!picked.length) picked.push(...all.filter((u) => u.role === 'admin'));
    return [...new Set(picked.map((u) => u.id))];
  }

  return {
    users, guest, peopleIn, EXPO_TOKEN,
    list: (userId, propertyId) => db.all('SELECT * FROM notifications WHERE user_id = ? AND property_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 50', userId, propertyId).map(P.notification),
    markRead(userId, propertyId, ids) {
      if (!ids) db.run('UPDATE notifications SET read = 1 WHERE user_id = ? AND property_id = ? AND read = 0', userId, propertyId);
      else db.tx(() => ids.forEach((id) => db.run('UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?', id, userId)));
    },
    saveToken(principal, token, platform) {
      db.run('INSERT INTO push_tokens (token, user_id, stay_id, platform, created_at) VALUES (?,?,?,?,?) ON CONFLICT(token) DO UPDATE SET user_id = excluded.user_id, stay_id = excluded.stay_id, platform = excluded.platform',
        token, principal.user?.id ?? null, principal.stay?.id ?? null, platform, iso());
    },
    removeToken(principal, token) {
      db.run('DELETE FROM push_tokens WHERE token = ? AND (user_id = ? OR stay_id = ?)', token, principal.user?.id ?? null, principal.stay?.id ?? null);
    },
  };
};
