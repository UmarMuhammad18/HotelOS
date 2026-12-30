'use strict';
/**
 * Keeps the demo alive: one small believable event every 20 to 60 seconds.
 * It never touches James Harrington (BK-1000), emergencies, work held by a demo login, or anything a person changed in the last ten minutes,
 * and it only adds work while the board is short, so the demo never fills up.
 */
const { REQUESTS } = require('./content');
const { iso, localHour, localDate, plusMinutes } = require('../lib/time');
const { ACTIVE } = require('../lib/enums');

/** James, two late arrivals and one departure stay as they are, so check-in and check-out can always be shown. */
const FIXED = "('sty_demo_james','sty_demo_late1','sty_demo_late2','sty_demo_leaving')";
const NOT_FIXED = `s.id NOT IN ${FIXED}`;
const HOTELS = [['prp_london', 6], ['prp_bath', 2], ['prp_edinburgh', 3]];
const CAP = { prp_london: 14, prp_bath: 7, prp_edinburgh: 9 };
const QUESTIONS = ['Is there anywhere nearby that does a good flat white?', 'Would you happen to know if there is a pharmacy open late?', 'What time does the bar close tonight?', 'Could you tell me if the restaurant does small plates?', 'Is it far to walk to the station from here?'];
const ANSWERS = ['Good question. I have asked the concierge and will message you in a few minutes.', 'Yes, turn left out of the front door and it is about five minutes on foot. Ask at the desk for a map.', 'The bar serves until midnight tonight.', 'Happy to help. Come by the desk when you are heading out and I will show you.'];

module.exports = (ctx) => {
  const { db } = ctx;
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const quiet = () => plusMinutes(new Date(), -10);
  const untouchedRoom = "(r.id IS NULL OR r.touched_at IS NULL OR r.touched_at < ?)";
  const as = (u) => ({ kind: 'staff', id: u.id, name: u.name, simulated: true });
  function worker(property, department) {
    const all = ctx.people.usersAt(property.id).filter((u) => u.role === 'staff' && !u.demo_login);
    const team = all.filter((u) => u.department === department);
    const on = team.filter((u) => ctx.people.onShift(u, property));
    return pick(on.length ? on : team.length ? team : all);
  }

  /** London keeps at least three rooms dirty or being cleaned, so the board always shows every state. */
  const keepsDirty = (property) => property.id === 'prp_london' && db.get("SELECT COUNT(*) AS n FROM rooms WHERE property_id = ? AND out_of_order = 0 AND housekeeping IN ('dirty','cleaning')", property.id).n <= 3;

  function progress(property) {
    const t = db.get(`SELECT t.* FROM tasks t LEFT JOIN rooms r ON r.id = t.room_id LEFT JOIN users u ON u.id = t.assignee_id
      WHERE t.property_id = ? AND t.status IN ${ACTIVE} AND t.priority != 'emergency' AND COALESCE(t.stay_id, '') NOT IN ${FIXED} AND COALESCE(u.demo_login, 0) = 0
        ${keepsDirty(property) ? "AND t.issue != 'turnover'" : ''} AND (t.touched_at IS NULL OR t.touched_at < ?) AND ${untouchedRoom} AND (t.due_at IS NULL OR t.due_at < ?) AND (t.status != 'in_progress' OR t.started_at < ?)
      ORDER BY t.status = 'in_progress' DESC, t.due_at LIMIT 1 OFFSET ?`, property.id, quiet(), quiet(), plusMinutes(new Date(), 240), plusMinutes(new Date(), -4), Math.floor(Math.random() * 3));
    if (!t) return false;
    const who = t.assignee_id ? db.get('SELECT id, name FROM users WHERE id = ?', t.assignee_id) : worker(property, t.department);
    ctx.tasks.update(property, t.id, { status: t.status === 'in_progress' ? 'done' : 'in_progress' }, as(who));
    return true;
  }

  const someGuest = (property, extra = '') => {
    const rows = db.all(`SELECT s.*, g.first_name || ' ' || g.last_name AS guest_name FROM stays s JOIN guests g ON g.id = s.guest_id JOIN rooms r ON r.id = s.room_id
      WHERE s.property_id = ? AND s.status = 'in_house' AND ${NOT_FIXED} AND s.check_out > ? AND ${untouchedRoom} ${extra}`, property.id, localDate(new Date(), property.timezone), quiet());
    return rows.length ? pick(rows) : null;
  };

  function request(property) {
    const active = db.get(`SELECT COUNT(*) AS n FROM tasks WHERE property_id = ? AND status IN ${ACTIVE} AND issue != 'turnover'`, property.id).n;
    if (active >= CAP[property.id]) return false;
    const hour = localHour(new Date(), property.timezone);
    const menu = REQUESTS.filter((q) => hour >= q.at[0] && hour <= q.at[1] && !['complaint', 'wake_up', 'cot'].includes(q.issue) && (!q.spa || ctx.people.usersAt(property.id).some((u) => u.department === 'spa')));
    const stay = someGuest(property, `AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.stay_id = s.id AND t.status IN ${ACTIVE})`);
    if (!menu.length || !stay) return false;
    let n = Math.random() * menu.reduce((a, q) => a + q.w, 0);
    const q = menu.find((x) => (n -= x.w) <= 0) ?? menu[0];
    ctx.router.dispatch(property, { issue: q.issue, department: q.dep, title: q.title, priority: q.pri ?? 'normal' }, { stay, text: pick(q.says), source: 'guest', guestTitle: q.guest, actor: { kind: 'guest', id: stay.guest_id, name: stay.guest_name, simulated: true } });
    return true;
  }

  function message(property) {
    // Answer something first, so unread threads never pile up. Only threads the demo itself started.
    const waiting = db.get("SELECT m.stay_id FROM messages m JOIN stays s ON s.id = m.stay_id WHERE m.property_id = ? AND m.read_by_staff = 0 AND m.id LIKE 'msg_sim%' AND m.created_at < ? AND s.status = 'in_house' LIMIT 1", property.id, plusMinutes(new Date(), -3));
    if (waiting) {
      const who = worker(property, 'front_desk');
      ctx.inbox.reply(property, waiting.stay_id, pick(ANSWERS.slice(0, 2)), as(who));
      return true;
    }
    const hour = localHour(new Date(), property.timezone);
    if (hour < 8 || hour > 22 || db.get("SELECT COUNT(DISTINCT stay_id) AS n FROM messages WHERE property_id = ? AND read_by_staff = 0", property.id).n >= 4) return false;
    const stay = someGuest(property, 'AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.stay_id = s.id)');
    if (!stay) return false;
    const m = ctx.inbox.post({ stay, author: 'guest', authorName: stay.guest_name, text: pick(QUESTIONS) });
    db.run('UPDATE messages SET id = ? WHERE id = ?', `msg_sim${m.id.slice(4)}`, m.id);
    return true;
  }

  function housekeeping(property) {
    const hour = localHour(new Date(), property.timezone);
    if (hour < 8.5 || hour > 17 || keepsDirty(property)) return false;
    const r = db.get(`SELECT r.* FROM rooms r JOIN stays s ON s.room_id = r.id AND s.status = 'in_house' WHERE r.property_id = ? AND r.housekeeping IN ('dirty','cleaning') AND r.do_not_disturb = 0 AND ${NOT_FIXED} AND ${untouchedRoom}
      ORDER BY r.housekeeping = 'cleaning' DESC LIMIT 1 OFFSET ?`, property.id, quiet(), Math.floor(Math.random() * 2));
    if (!r) return false;
    ctx.rooms.setHousekeeping(property, r.id, r.housekeeping === 'cleaning' ? 'clean' : 'cleaning', as(worker(property, 'housekeeping')));
    return true;
  }

  function doors(property) {
    const hour = localHour(new Date(), property.timezone);
    const today = localDate(new Date(), property.timezone);
    const desk = as(worker(property, 'front_desk'));
    if (hour >= 7 && hour < 13) {
      const s = db.get(`SELECT s.* FROM stays s JOIN rooms r ON r.id = s.room_id WHERE s.property_id = ? AND s.status = 'in_house' AND s.check_out <= ? AND ${NOT_FIXED} AND ${untouchedRoom} LIMIT 1`, property.id, today, quiet());
      if (!s) return false;
      return db.tx(() => {
        const { balanceMinor } = ctx.stays.folio(s.id, property.currency);
        if (balanceMinor > 0) ctx.stays.addLine(s, { date: today, description: 'Card payment', category: 'payment', amountMinor: -balanceMinor });
        ctx.stays.checkOut(property, s.id, desk);
        return true;
      });
    }
    if (hour >= 14.5 && hour < 23.5) {
      const s = db.get(`SELECT s.id, s.room_id FROM stays s JOIN rooms r ON r.id = s.room_id WHERE s.property_id = ? AND s.status = 'booked' AND ${NOT_FIXED} AND s.check_in = ? AND r.out_of_order = 0 AND r.housekeeping IN ('clean','inspected') AND ${untouchedRoom}
        AND NOT EXISTS (SELECT 1 FROM stays x WHERE x.room_id = r.id AND x.status = 'in_house') LIMIT 1`, property.id, today, quiet());
      if (!s) return false;
      ctx.stays.checkIn(property, s.id, s.room_id, desk);
      return true;
    }
    return false;
  }

  /** One event. Tries the drawn kind first and falls back to moving work along. */
  function tick() {
    let n = Math.random() * HOTELS.reduce((a, [, w]) => a + w, 0);
    const [propertyId] = HOTELS.find(([, w]) => (n -= w) <= 0) ?? HOTELS[0];
    const property = ctx.people.getProperty(propertyId);
    if (!property) return null;
    const roll = Math.random();
    const kinds = roll < 0.36 ? [progress, request] : roll < 0.62 ? [request, progress] : roll < 0.74 ? [message, progress] : roll < 0.9 ? [housekeeping, progress, request] : [doors, progress, request];
    for (const kind of kinds) if (kind(property)) return { property: propertyId, kind: kind.name, at: iso() };
    return null;
  }
  return { tick };
};
