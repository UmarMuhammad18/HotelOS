'use strict';
const P = require('./present');
const E = require('../lib/errors');
const { newId } = require('../lib/ids');
const { iso } = require('../lib/time');

module.exports = (ctx) => {
  const { db } = ctx;
  const get = (id) => P.message(db.get('SELECT * FROM messages WHERE id = ?', id));

  function post({ stay, author, authorName, text, taskId = null }) {
    return db.tx(() => {
      const row = { id: newId('msg'), stay_id: stay.id, property_id: stay.property_id, author, author_name: authorName, text, task_id: taskId, read_by_staff: author === 'guest' ? 0 : 1, read_by_guest: author === 'guest' ? 1 : 0, created_at: iso() };
      db.insert('messages', row);
      const message = P.message(row);
      db.afterCommit(() => {
        const event = { type: 'message.created', message, stayId: stay.id };
        ctx.hub.staff(stay.property_id, event);
        ctx.hub.guest(stay.id, event);
      });
      return message;
    });
  }

  const THREAD_SQL = `SELECT s.id AS stay_id, s.guest_id, s.room_id, g.first_name || ' ' || g.last_name AS guest_name, g.vip, r.number AS room_number,
      (SELECT id FROM messages m WHERE m.stay_id = s.id ORDER BY created_at DESC, rowid DESC LIMIT 1) AS last_id,
      (SELECT COUNT(*) FROM messages m WHERE m.stay_id = s.id AND m.author = 'guest' AND m.read_by_staff = 0) AS unread
    FROM stays s JOIN guests g ON g.id = s.guest_id LEFT JOIN rooms r ON r.id = s.room_id`;
  const thread = (r) => ({ stayId: r.stay_id, guestId: r.guest_id, guestName: r.guest_name, vip: !!r.vip, roomNumber: r.room_number, lastMessage: r.last_id ? get(r.last_id) : null, unread: r.unread });
  const find = (property, stayId) => {
    const r = db.get(`${THREAD_SQL} WHERE s.id = ? AND s.property_id = ? AND g.anonymised_at IS NULL`, stayId, property.id);
    if (!r) throw E.notFound('That conversation');
    return r;
  };
  const messages = (stayId) => db.all('SELECT * FROM (SELECT *, rowid AS n FROM messages WHERE stay_id = ? ORDER BY created_at DESC, n DESC LIMIT 500) ORDER BY created_at, n', stayId).map(P.message);

  return {
    post, get, messages,
    link: (messageId, taskId) => db.run('UPDATE messages SET task_id = ? WHERE id = ?', taskId, messageId),
    /** Conversations with anyone in house, plus others who wrote in the last two weeks. Unread first. */
    list: (property) => db.all(`${THREAD_SQL} WHERE s.property_id = ? AND g.anonymised_at IS NULL AND s.id IN (SELECT DISTINCT stay_id FROM messages WHERE property_id = ? AND created_at > ?)
        AND (s.status IN ('in_house','booked') OR s.check_out >= ?) LIMIT 200`, property.id, property.id, iso(Date.now() - 60 * 86_400_000), iso(Date.now() - 14 * 86_400_000).slice(0, 10))
      .map(thread).sort((a, b) => (b.unread > 0) - (a.unread > 0) || (a.lastMessage.createdAt < b.lastMessage.createdAt ? 1 : -1)),
    unreadCount: (propertyId) => db.get("SELECT COUNT(*) AS n FROM messages WHERE property_id = ? AND read_by_staff = 0 AND author = 'guest'", propertyId).n,
    open(property, stayId) {
      find(property, stayId);
      db.run('UPDATE messages SET read_by_staff = 1 WHERE stay_id = ? AND read_by_staff = 0', stayId);
      return { thread: thread(find(property, stayId)), messages: messages(stayId) };
    },
    reply(property, stayId, text, actor) {
      return db.tx(() => {
        find(property, stayId);
        const stay = ctx.stays.row(stayId);
        if (stay.status === 'cancelled') throw E.conflict('stay_cancelled', 'This booking was cancelled, so the guest will not see a reply.');
        const message = post({ stay, author: 'staff', authorName: actor.name, text });
        db.run('UPDATE messages SET read_by_staff = 1 WHERE stay_id = ? AND read_by_staff = 0', stayId);
        ctx.log.activity(property.id, actor, `Replied to ${ctx.stays.guestName(stay.guest_id)}`, stay.status === 'in_house' ? stay.room_number : null);
        ctx.notify.guest(stayId, { title: `${actor.name.split(' ')[0]} at ${property.name}`, body: text, link: '/stay/messages' });
        return message;
      });
    },
    guestOpen(stayId) {
      db.run('UPDATE messages SET read_by_guest = 1 WHERE stay_id = ? AND read_by_guest = 0', stayId);
      return messages(stayId);
    },
    guestUnread: (stayId) => db.get('SELECT COUNT(*) AS n FROM messages WHERE stay_id = ? AND read_by_guest = 0', stayId).n,
    /** No task fits, so a person needs to read this one. */
    tellFrontDesk(property, stay, text) {
      const people = ctx.notify.peopleIn(property, ['front_desk']);
      ctx.notify.users(people, property.id, { title: `Message from ${ctx.stays.guestName(stay.guest_id)}`, body: text.slice(0, 180), kind: 'message', link: `/app/inbox/${stay.id}` }, { sendPush: true });
    },
  };
};
