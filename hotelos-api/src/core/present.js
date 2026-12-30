'use strict';
/** Database rows to contract shapes, plus the SELECTs that feed them. */
const { ACTIVE } = require('../lib/enums');

const property = (r) => ({
  id: r.id, name: r.name, city: r.city, currency: r.currency, timezone: r.timezone, roomCount: r.room_count,
  phone: r.phone, wifiName: r.wifi_name, wifiPassword: r.wifi_password, checkInTime: r.check_in_time, checkOutTime: r.check_out_time,
  quietHoursStart: r.quiet_hours_start, quietHoursEnd: r.quiet_hours_end,
});
const PROPERTY_SQL = 'SELECT p.*, (SELECT COUNT(*) FROM rooms WHERE property_id = p.id) AS room_count FROM properties p';

const TASK_SQL = `SELECT t.*, r.number AS room_number, g.first_name || ' ' || g.last_name AS guest_name, u.name AS assignee_name
  FROM tasks t LEFT JOIN rooms r ON r.id = t.room_id LEFT JOIN guests g ON g.id = t.guest_id LEFT JOIN users u ON u.id = t.assignee_id`;
const isActive = (status) => status === 'open' || status === 'assigned' || status === 'in_progress';
const task = (r) => ({
  id: r.id, propertyId: r.property_id, ref: r.ref, title: r.title, description: r.description,
  department: r.department, priority: r.priority, status: r.status, source: r.source,
  roomId: r.room_id, roomNumber: r.room_number, guestId: r.guest_id, guestName: r.guest_name,
  assignee: r.assignee_id ? { id: r.assignee_id, name: r.assignee_name } : null,
  createdAt: r.created_at, dueAt: r.due_at, startedAt: r.started_at, completedAt: r.completed_at,
  overdue: isActive(r.status) && r.due_at !== null && r.due_at < new Date().toISOString(),
});
/** What the guest sees: their own words, never staff edits, notes or surnames. */
const guestTask = (r) => ({
  ...task(r), title: r.guest_title ?? r.title, description: r.guest_text ?? '',
  assignee: r.assignee_id ? { id: r.assignee_id, name: r.assignee_name.split(' ')[0] } : null,
});
const taskEvent = (r) => ({ id: r.id, taskId: r.task_id, kind: r.kind, text: r.text, actor: r.actor, createdAt: r.created_at });

/** While an early check-out is under way, nights that will not be slept are not on the bill. Matches folio() in stays.js. */
const STAY_SQL = `SELECT s.*, r.number AS room_number, (SELECT COALESCE(SUM(amount_minor), 0) FROM folio_lines WHERE stay_id = s.id
    AND NOT (category = 'room' AND s.leaving_on IS NOT NULL AND s.leaving_until > strftime('%Y-%m-%dT%H:%M:%fZ', 'now') AND date >= s.leaving_on)) AS balance
  FROM stays s LEFT JOIN rooms r ON r.id = s.room_id`;
const nightsOf = (a, b) => Math.max(1, Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000));
const stay = (r) => ({
  id: r.id, propertyId: r.property_id, guestId: r.guest_id, bookingRef: r.booking_ref, roomId: r.room_id, roomNumber: r.room_number,
  roomType: r.room_type, status: r.status, checkIn: r.check_in, checkOut: r.check_out, adults: r.adults,
  nights: nightsOf(r.check_in, r.check_out), balanceMinor: r.balance,
});

/** Parameters: today, today, today. */
const ROOM_SQL = `SELECT r.*, s.id AS stay_id, s.check_out, g.id AS guest_id, g.first_name || ' ' || g.last_name AS guest_name, g.vip,
    COALESCE((SELECT rate_minor FROM rates WHERE property_id = r.property_id AND room_type = r.type AND date = ?), r.rate_minor) AS rate_today,
    EXISTS (SELECT 1 FROM stays b WHERE b.room_id = r.id AND b.status = 'booked' AND b.check_in = ?) AS arriving,
    (s.check_out IS NOT NULL AND s.check_out <= ?) AS departing,
    (SELECT COUNT(*) FROM tasks t WHERE t.room_id = r.id AND t.status IN ${ACTIVE}) AS open_tasks
  FROM rooms r LEFT JOIN stays s ON s.room_id = r.id AND s.status = 'in_house' LEFT JOIN guests g ON g.id = s.guest_id`;
const room = (r) => ({
  id: r.id, propertyId: r.property_id, number: r.number, floor: r.floor, type: r.type,
  occupied: r.stay_id !== null, housekeeping: r.housekeeping, outOfOrder: !!r.out_of_order, doNotDisturb: !!r.do_not_disturb,
  arrivingToday: !!r.arriving, departingToday: !!r.departing, rateMinor: r.rate_today, lastCleanedAt: r.last_cleaned_at, note: r.note,
  guest: r.stay_id ? { guestId: r.guest_id, stayId: r.stay_id, name: r.guest_name, vip: !!r.vip, checkOut: r.check_out } : null,
  openTasks: r.open_tasks,
});

const message = (r) => ({ id: r.id, stayId: r.stay_id, author: r.author, authorName: r.author_name, text: r.text, taskId: r.task_id, createdAt: r.created_at });

const SUGGESTION_SQL = `SELECT x.*, g.first_name || ' ' || g.last_name AS guest_name, r.number AS room_number
  FROM suggestions x LEFT JOIN guests g ON g.id = x.guest_id LEFT JOIN stays s ON s.id = x.stay_id LEFT JOIN rooms r ON r.id = s.room_id`;
const suggestion = (r) => ({
  id: r.id, propertyId: r.property_id, guestId: r.guest_id, guestName: r.guest_name, roomNumber: r.room_number,
  title: r.title, reason: r.reason, department: r.department, status: r.status, createdAt: r.created_at,
});
const notification = (r) => ({ id: r.id, title: r.title, body: r.body, kind: r.kind, link: r.link, read: !!r.read, createdAt: r.created_at });
const activity = (r) => ({ id: r.id, actor: r.actor, actorKind: r.actor_kind, text: r.text, roomNumber: r.room_number, createdAt: r.created_at });
const review = (r) => ({ id: r.id, guestName: r.guest_name, rating: r.rating, comment: r.comment, source: r.source, response: r.response, respondedAt: r.responded_at, createdAt: r.created_at });
const rateSuggestion = (r) => ({ id: r.id, roomType: r.room_type, date: r.date, currentMinor: r.current_minor, suggestedMinor: r.suggested_minor, reason: r.reason, status: r.status });
const offer = (r) => ({ id: r.id, kind: r.kind, title: r.title, description: r.description, priceMinor: r.price_minor, status: r.status });
const auditEntry = (r) => ({ id: r.id, actor: r.actor, action: r.action, target: r.target, detail: r.detail, createdAt: r.created_at });
const apiKey = (r) => ({ id: r.id, name: r.name, propertyId: r.property_id, prefix: r.prefix, lastUsedAt: r.last_used_at, createdAt: r.created_at });

module.exports = {
  property, PROPERTY_SQL, task, guestTask, TASK_SQL, taskEvent, stay, STAY_SQL, room, ROOM_SQL, message, suggestion, SUGGESTION_SQL,
  notification, activity, review, rateSuggestion, offer, auditEntry, apiKey, isActive, nightsOf,
};
