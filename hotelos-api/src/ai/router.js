'use strict';
/** Turns what a guest (or a connected system) says into work for the right team. */
const { classify, parseTime, saysAgain, replyLanguage } = require('./classify');
const replies = require('./replies');
const E = require('../lib/errors');
const { zoned, localDate, localTime, addDays, isTime, plusMinutes } = require('../lib/time');
const { ACTIVE, departmentPhrase } = require('../lib/enums');

const HOTELOS = { kind: 'ai', name: 'HotelOS' };
/** The buttons in the guest app, mapped to the same issues the classifier uses. */
const KINDS = {
  towels: ['towels', 'housekeeping', 'Bring fresh towels', 'Fresh towels'], cleaning: ['cleaning', 'housekeeping', 'Clean the room', 'Room cleaning'],
  maintenance: ['other_fault', 'maintenance', 'Something in the room is not working', 'Something to fix'], room_service: ['room_service', 'food_beverage', 'Room service order', 'Room service'],
  wake_up: ['wake_up', 'front_desk', 'Wake-up call', 'Wake-up call'], luggage: ['luggage', 'front_desk', 'Help with luggage', 'Help with luggage'],
  taxi: ['taxi', 'concierge', 'Book a taxi', 'Taxi'], late_checkout: ['late_checkout', 'front_desk', 'Late checkout request', 'Late checkout'],
  other: ['other', 'front_desk', 'Guest request', 'Your request'],
};
const TIMED = new Set(['wake_up', 'taxi', 'restaurant', 'spa', 'room_service', 'luggage', 'towels', 'cleaning']);

module.exports = (ctx) => {
  const { db } = ctx;

  /** The next time a clock shows this, in the hotel's timezone. */
  function nextAt(property, time) {
    const today = localDate(new Date(), property.timezone);
    return zoned(time > localTime(new Date(), property.timezone) ? today : addDays(today, 1), time, property.timezone).toISOString();
  }
  function titleWithTime(item) {
    return item.time && ['wake_up', 'taxi', 'restaurant', 'spa', 'late_checkout'].includes(item.issue) ? `${item.title}${item.issue === 'late_checkout' ? ' until' : ' for'} ${item.time}` : item.title;
  }

  /** Creates one task from a classified item, applying the repeat rule. */
  function dispatch(property, item, { stay = null, room = null, text, actor, source, guestTitle, dueAt, autoRouted = true }) {
    const roomId = stay?.status === 'in_house' ? stay.room_id : room?.id ?? null;
    const previous = item.priority === 'emergency' ? null : ctx.tasks.findRepeat(roomId, item.department, item.issue, saysAgain(text));
    const priority = previous ? ctx.tasks.raise(item.priority) : item.priority;
    const due = dueAt ?? (item.time && TIMED.has(item.issue) ? nextAt(property, item.time) : undefined);
    const task = ctx.tasks.create(property, {
      title: titleWithTime(item), description: previous ? `${text}\n\nSecond report in 24 hours. See ${previous.ref}: ${previous.title}.` : text,
      department: item.department, priority, issue: item.issue, source, autoRouted, dueAt: due,
      stayId: stay?.id ?? null, guestId: stay?.guest_id ?? null, roomId,
      guestTitle: actor.kind === 'guest' ? guestTitle ?? titleWithTime(item) : null, guestText: actor.kind === 'guest' ? text : null, repeatOf: previous?.id ?? null,
      createdText: actor.kind === 'guest' ? 'Asked by the guest, routed by HotelOS' : `Reported through ${actor.name}`,
    }, actor);
    if (previous) flagRepeat(property, task, previous, stay);
    return { task, repeat: !!previous, waits: !due && ctx.tasks.waitsForMorning(property, priority, item.issue) };
  }

  function flagRepeat(property, task, previous, stay) {
    if (task.department === 'guest_relations') return;
    const open = task.roomId && db.get(`SELECT 1 FROM tasks WHERE room_id = ? AND issue = 'follow_up' AND status IN ${ACTIVE}`, task.roomId);
    if (open) return;
    ctx.tasks.create(property, {
      title: stay ? 'Check in with this guest: repeat problem' : `Look into repeat problem in room ${task.roomNumber}`,
      description: `${previous.ref} (${previous.title}) and now ${task.ref} (${task.title}) within 24 hours.`,
      department: 'guest_relations', priority: 'high', issue: 'follow_up', source: 'ai', roomId: task.roomId, stayId: stay?.id ?? null, guestId: stay?.guest_id ?? null,
      createdText: 'Flagged by HotelOS after a second report', activityText: 'Second report in 24 hours, guest relations told',
    }, HOTELOS);
  }

  /** Emergencies never wait for anything: this is synchronous and makes no network call. */
  function emergency(property, { type, title, department = 'security', text, stay = null, room = null, actor, source, guestTitle }) {
    return ctx.tasks.create(property, {
      title, description: text, department, priority: 'emergency', issue: `emergency_${type}`, source, autoRouted: source !== 'staff',
      stayId: stay?.id ?? null, guestId: stay?.guest_id ?? null, roomId: stay?.status === 'in_house' ? stay.room_id : room?.id ?? null,
      guestTitle: guestTitle ?? null, guestText: guestTitle ? text : null, activityText: `Emergency: ${title}`,
    }, actor);
  }

  async function guestMessage(principal, text) {
    const { stay, guest, property, actor } = principal;
    const message = ctx.inbox.post({ stay, author: 'guest', authorName: actor.name, text });
    const say = (reply, taskId = null) => (reply ? ctx.inbox.post({ stay, author: 'assistant', authorName: 'HotelOS', text: reply, taskId }) : null);
    const done = (reply, task) => ({ messages: [ctx.inbox.get(message.id), reply].filter(Boolean), ...(task ? { task: ctx.tasks.forStay(stay.id).find((t) => t.id === task.id) } : {}) });

    const result = classify(text);
    const language = replyLanguage(text, guest.language);
    if (result.kind === 'emergency') {
      const [item] = result.items;
      const task = db.tx(() => {
        const t = emergency(property, { type: result.emergency, title: item.title, department: item.department, text, stay, actor, source: 'guest', guestTitle: 'Emergency help' });
        ctx.inbox.link(message.id, t.id);
        return t;
      });
      return done(say(replies.emergencyReply(result.emergency, property, language), task.id), task);
    }
    if (stay.status === 'departed') { ctx.inbox.tellFrontDesk(property, stay, text); return done(say(replies.human(language))); }
    if (result.kind === 'thanks') return done(say(replies.thanks(language)));

    let { items } = result;
    let advised = null;
    if (ctx.advisor.enabled && result.kind !== 'cancel' && result.kind !== 'chase' && !result.topic) {
      advised = await ctx.advisor.ask({ stay, guest, property, text, language });
      if (advised?.emergency) {
        const task = emergency(property, { type: 'other', title: advised.items[0]?.title ?? 'Emergency reported', department: advised.items[0]?.department ?? 'security', text, stay, actor, source: 'guest', guestTitle: 'Emergency help' });
        ctx.inbox.link(message.id, task.id);
        return done(say(replies.emergencyReply('other', property, language), task.id), task);
      }
      // The rules know what each issue is. The advisor fills in when they found nothing.
      // Without a model behind it, the advisor's own rules know no more than ours, so a question stays a question.
      const useful = advised?.items.length && (advised.model || result.kind === 'chat');
      if (useful && !items.length) items = advised.items.map((i) => ({ ...i, priority: i.priority === 'emergency' ? 'high' : i.priority, issue: 'other', label: 'Other requests' }));
      else if (useful && advised.model) items = items.map((i) => { const a = advised.items.find((x) => x.department === i.department); return a?.priority === 'high' ? { ...i, priority: 'high' } : i; });
    }

    const spoken = advised?.reply && (advised.model || result.kind === 'chat') && (!advised.locale || advised.locale === language) ? advised.reply : null;
    if (items.length) {
      const made = db.tx(() => {
        const list = items.map((item) => dispatch(property, item, { stay, text, actor, source: 'guest' }));
        ctx.inbox.link(message.id, list[0].task.id);
        return list;
      });
      const reply = replies.taskReply(items, { language: language, roomNumber: stay.status === 'in_house' ? stay.room_number : null, repeat: made.some((m) => m.repeat), waits: made.some((m) => m.waits), property });
      if (items.some((i) => i.issue === 'wake_up' && !i.time)) ctx.inbox.tellFrontDesk(property, stay, text);
      return done(say(spoken && !made.some((m) => m.repeat || m.waits) ? spoken : reply, made[0].task.id), made[0].task);
    }

    const latest = db.get(`SELECT id, department, guest_title FROM tasks WHERE stay_id = ? AND guest_title IS NOT NULL AND status IN ${ACTIVE} ORDER BY created_at DESC LIMIT 1`, stay.id);
    if (result.kind === 'chase' && latest) {
      const task = ctx.tasks.escalate(property, latest.id, 'The guest is asking when this will happen', actor);
      ctx.inbox.link(message.id, task.id);
      return done(say(replies.chased(latest.guest_title, latest.department), task.id), task);
    }
    if (result.kind === 'cancel' && latest) {
      ctx.tasks.addNote(property, latest.id, `The guest wrote: "${text}"`, actor);
      ctx.inbox.tellFrontDesk(property, stay, text);
      return done(say(`Thank you. We have told ${departmentPhrase[latest.department]}, and the front desk will confirm here.`));
    }
    const known = result.kind === 'question' ? replies.answer(result.topic, property, stay) : null;
    if (known) return done(say(known));
    ctx.inbox.tellFrontDesk(property, stay, text);
    return done(say((advised?.triage ? null : spoken) ?? (db.get("SELECT 1 FROM messages WHERE stay_id = ? AND author = 'staff' AND created_at > ?", stay.id, plusMinutes(new Date(), -10)) ? null : replies.human(language))));
  }

  /** A button press in the guest app. Details are still read for emergencies and for a better title. */
  function guestRequest(principal, { kind, details = '', preferredTime = '' }) {
    const { stay, property, actor } = principal;
    if (stay.status === 'departed') throw E.conflict('stay_ended', 'You have checked out, so requests are closed. Message us if you need anything.');
    const [issue, department, title, guestTitle] = KINDS[kind];
    const read = details ? classify(details, { staff: true }) : { kind: 'chat', items: [] };
    if (read.kind === 'emergency') {
      const t = emergency(property, { type: read.emergency, title: read.items[0].title, department: read.items[0].department, text: details, stay, actor, source: 'guest', guestTitle: 'Emergency help' });
      return ctx.tasks.forStay(stay.id).find((x) => x.id === t.id);
    }
    let item = { issue, department, title, priority: 'normal' };
    const better = kind === 'other' ? read.items[0] : read.items.find((i) => i.department === department);
    if (better) item = { ...better };
    let dueAt;
    const wanted = preferredTime.trim();
    if (/^\d{4}-\d{2}-\d{2}T/.test(wanted) && !Number.isNaN(Date.parse(wanted))) {
      dueAt = new Date(wanted).toISOString();
      if (dueAt < plusMinutes(new Date(), -5)) throw E.invalid('That time has already passed. Choose a later one.');
      item.time = localTime(dueAt, property.timezone);
    } else {
      item.time = isTime(wanted) ? wanted : parseTime(wanted) ?? item.time ?? (TIMED.has(issue) || kind === 'late_checkout' ? parseTime(details) : null);
    }
    if (kind === 'wake_up' && !item.time) throw E.invalid('Tell us what time to call you, for example 07:00.');
    if (item.time && !dueAt && TIMED.has(item.issue)) dueAt = nextAt(property, item.time);
    const text = [details, wanted && !item.time ? `Preferred time: ${wanted}` : wanted && item.time ? `Preferred time: ${item.time}` : ''].filter(Boolean).join('\n');
    const { task } = dispatch(property, item, { stay, text, actor, source: 'guest', dueAt, guestTitle: kind === 'other' ? better?.title ?? guestTitle : `${guestTitle}${item.time ? `, ${item.time}` : ''}` });
    return ctx.tasks.forStay(stay.id).find((x) => x.id === task.id);
  }

  /** Text from another system: a sensor, a phone transcript, a messaging bridge. */
  function inbound(property, { roomNumber, text, source }, actor) {
    const room = roomNumber ? ctx.rooms.byNumber(property.id, roomNumber) : null;
    if (roomNumber && !room) throw E.invalid(`There is no room ${roomNumber} at this hotel.`);
    const stay = room ? db.get('SELECT * FROM stays WHERE room_id = ? AND status = \'in_house\'', room.id) ?? null : null;
    const read = classify(text, { staff: true });
    const full = `${text}\n\nReceived from ${source}.`;
    if (read.kind === 'emergency') return emergency(property, { type: read.emergency, title: read.items[0].title, department: read.items[0].department, text: full, stay, room, actor, source: 'system' });
    if (read.kind === 'thanks') return null;
    const item = read.items[0] ?? { issue: 'other', department: 'front_desk', priority: 'normal', title: `Message from ${source}` };
    return dispatch(property, item, { stay, room, text: full, actor, source: 'system' }).task;
  }

  return { guestMessage, guestRequest, inbound, dispatch, emergency, classify };
};
