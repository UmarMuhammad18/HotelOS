'use strict';
/** Answers short questions from staff using live rows, and turns reports into tasks. */
const { lowerFirst } = require('../lib/text');
const { classify } = require('./classify');
const P = require('../core/present');
const { addDays, localTime, longDay, iso } = require('../lib/time');
const { ACTIVE, departmentLabel, DEPARTMENTS } = require('../lib/enums');

const join = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const some = (list, n = 12) => (list.length > n ? `${list.slice(0, n).join(', ')} and ${list.length - n} more` : join(list));
const s = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const HK = { dirty: 'needs cleaning', cleaning: 'is being cleaned', clean: 'is clean', inspected: 'is clean and inspected' };

module.exports = (ctx) => {
  const { db } = ctx;
  const link = (label, to) => ({ label, to });
  const taskLink = (t) => link(`Open ${t.ref}`, `/app/tasks?task=${t.id}`);
  const HELP = 'You can ask "which rooms are ready?", "who is in 204?" or "what is overdue?". You can also report something, like "AC broken in 206" or "towels to 310".';

  function findRoom(property, text) {
    const numbers = [...text.matchAll(/\b(?:room\s*)?([a-z]?\d{1,4}[a-z]?)\b/gi)].map((m) => m[1]);
    for (const n of numbers) { const r = ctx.rooms.byNumber(property.id, n); if (r) return { room: ctx.rooms.get(property, r.id) }; }
    const named = text.match(/\b(?:room|in|for|to|rm)\s+#?(\d{2,4})\b(?!\s*(?:pm|am|:))/i);
    return { room: null, missing: named?.[1] ?? null };
  }
  function findGuest(property, text) {
    const words = text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[a-z'-]{3,}/g) ?? [];
    const people = db.all("SELECT g.id, g.first_name, g.last_name, s.id AS stay_id, s.status FROM stays s JOIN guests g ON g.id = s.guest_id WHERE s.property_id = ? AND s.status IN ('in_house','booked') AND s.check_in <= ? AND g.anonymised_at IS NULL ORDER BY s.status = 'in_house' DESC", property.id, addDays(ctx.rooms.today(property), 1));
    const plain = (x) => x.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    const hit = (g) => words.some((w) => w === plain(g.last_name) || w === `${plain(g.last_name)}'s`);
    return people.find((g) => hit(g) && words.includes(plain(g.first_name))) ?? people.find(hit) ?? null;
  }

  function ask(property, text, principal) {
    const { actor, user } = principal;
    const t = ` ${text.toLowerCase().replace(/[’']/g, '')} `;
    const { room, missing } = findRoom(property, text);
    const read = classify(text, { staff: true });
    const say = (reply, links = [], tasks = []) => ({ reply, tasks, links });
    const question = /\?\s*$/.test(text) || /^\s*(which|what|whats|who|whos|how|is|are|where|when|any|show|list|do|does|has|have|tell me|find)\b/.test(t);

    if (read.kind === 'emergency') {
      const task = ctx.router.emergency(property, { type: read.emergency, title: read.items[0].title, department: read.items[0].department, text, room, actor, source: 'staff' });
      return say(`Emergency raised${room ? ` for room ${room.number}` : ''}. Security and the front desk have been alerted.${room ? '' : ' Add the room number to the task if you know it.'}`, [taskLink(task)], [task]);
    }

    if (!question || !/\b(ready|clean|dirty|free|vacant|available|overdue|arriv|depart|leaving|checking|vip|occupan|full|busy|order|who|whos|status|tasks?|jobs?|unread|message)/.test(t)) {
      if (read.items.length && !(question && !/\b(can|could|please|need)\b/.test(t))) {
        if (!room && missing) return say(`There is no room ${missing} at ${property.name}. Check the number and try again.`, [link('See all rooms', '/app/rooms')]);
        const guest = room ? null : findGuest(property, text);
        const stay = guest ? ctx.stays.row(guest.stay_id) : room?.guest ? ctx.stays.row(room.guest.stayId) : null;
        const made = db.tx(() => read.items.map((item) => ctx.router.dispatch(property, item, { stay, room, text, actor, source: 'staff', autoRouted: true })));
        const tasks = made.map((m) => m.task);
        const place = room ? ` for room ${room.number}` : tasks[0].roomNumber ? ` for room ${tasks[0].roomNumber}` : '';
        return say(`${tasks.length === 1 ? `Sent to ${departmentLabel[tasks[0].department].toLowerCase()}` : `Created ${tasks.length} tasks`}${place}: ${join(tasks.map((x) => lowerFirst(x.title)))}.${made.some((m) => m.repeat) ? ' This is the second report in a day, so it is marked high priority and guest relations know.' : ''}${place ? '' : ' There was no room number, so add one if it matters.'}`, tasks.map(taskLink), tasks);
      }
    }

    if (room && !/\b(which|what) rooms\b/.test(t)) return aboutRoom(property, room);
    if (missing && /\broom\b/.test(t)) return say(`There is no room ${missing} at ${property.name}.`, [link('See all rooms', '/app/rooms')]);

    const o = ctx.overview.get(property);
    const rooms = () => ctx.rooms.list(property);
    const nums = (list) => some(list.map((r) => r.number));
    const roomsLink = link('Open rooms', '/app/rooms');
    if (/\b(out of order|closed rooms?|ooo)\b/.test(t)) { const l = rooms().filter((r) => r.outOfOrder); return say(l.length ? `${s(l.length, 'room is', 'rooms are')} out of order: ${nums(l)}.` : 'No rooms are out of order.', [roomsLink]); }
    if (/\b(dirty|need(s|ing)? clean\w*|to clean|not clean|turnovers?)\b/.test(t)) { const l = rooms().filter((r) => r.housekeeping === 'dirty' && !r.outOfOrder); const due = l.filter((r) => r.arrivingToday); return say(l.length ? `${s(l.length, 'room needs', 'rooms need')} cleaning: ${nums(l)}.${due.length ? ` Start with ${nums(due)}, because guests arrive there today.` : ''}` : 'Every room is clean or being cleaned.', [roomsLink]); }
    if (/\b(ready|free|vacant|available|empty|clean|inspected)\b/.test(t)) { const l = rooms().filter((r) => !r.occupied && !r.outOfOrder && (r.housekeeping === 'clean' || r.housekeeping === 'inspected')); return say(l.length ? `${s(l.length, 'room is', 'rooms are')} ready: ${nums(l)}.` : `No rooms are ready yet. ${s(o.rooms.cleaning, 'is', 'are')} being cleaned.`, [roomsLink]); }
    if (/\b(vips?)\b/.test(t)) { const l = [...ctx.guests.list(property, { status: 'in_house' }), ...ctx.guests.list(property, { status: 'arriving' })].filter((g) => g.vip); return say(l.length ? `VIPs today: ${some(l.map((g) => `${g.name} (${g.stay.status === 'in_house' ? `room ${g.stay.roomNumber}` : 'arriving'})`), 8)}.` : 'No VIPs are in house or arriving today.', l.slice(0, 4).map((g) => link(g.name, `/app/guests/${g.id}`))); }
    if (/\b(overdue|late tasks?|behind|past (their|its) time)\b/.test(t)) { const l = ctx.tasks.list(property, { status: 'active' }, {}).filter((x) => x.overdue); return say(l.length ? `${s(l.length, 'task is', 'tasks are')} overdue. The oldest: ${some(l.slice(0, 4).map((x) => `${lowerFirst(x.title)}${x.roomNumber ? ` in ${x.roomNumber}` : ''}`))}.` : 'Nothing is overdue.', l.length ? l.slice(0, 3).map(taskLink) : [], l.slice(0, 5)); }
    if (/\b(arriv\w*|check(ing)? ?-?ins?|coming today|expected)\b/.test(t)) {
      if (/\btomorrow\b/.test(t)) { const d = addDays(ctx.rooms.today(property), 1); const n = db.get("SELECT COUNT(*) AS n FROM stays WHERE property_id = ? AND status = 'booked' AND check_in = ?", property.id, d).n; return say(`${s(n, 'guest arrives', 'guests arrive')} on ${longDay(d)}.`, [link('Open guests', '/app/guests?status=all')]); }
      const left = ctx.guests.list(property, { status: 'arriving' });
      return say(`${o.arrivals.checkedIn} of ${o.arrivals.expected} arrivals have checked in.${left.length ? ` Still to come: ${some(left.map((g) => g.name), 6)}.` : ' Everyone is here.'}`, [link('See arrivals', '/app/guests?status=arriving')]);
    }
    if (/\b(depart\w*|leaving|check(ing)? ?-?outs?)\b/.test(t)) { const l = rooms().filter((r) => r.departingToday); return say(`${o.departures.checkedOut} of ${o.departures.expected} departures have left.${l.length ? ` Still in: ${some(l.map((r) => `${r.guest.name} (${r.number})`), 6)}.` : ''}`, [link('Open guests', '/app/guests')]); }
    if (/\b(occupan\w*|how (full|busy)|house count)\b/.test(t)) return say(`${o.occupancy.occupied} of ${o.occupancy.total} rooms are occupied, ${Math.round((o.occupancy.occupied / (o.occupancy.total || 1)) * 100)}%. ${s(o.rooms.ready, 'room is', 'rooms are')} ready to sell.`, [roomsLink]);
    if (/\b(unread|messages?|inbox|waiting for (a )?reply)\b/.test(t)) return say(o.unreadMessages ? `${s(o.unreadMessages, 'guest message is', 'guest messages are')} waiting for a reply.` : 'Every guest message has been read.', [link('Open inbox', '/app/inbox')]);
    if (/\b(my (tasks?|jobs?|work|list)|assigned to me|what should i do|whats next|what next)\b/.test(t)) { const l = ctx.tasks.list(property, { status: 'active', assignee: 'me' }, user); return say(l.length ? `You have ${s(l.length, 'task')}. Next: ${lowerFirst(l[0].title)}${l[0].roomNumber ? ` in room ${l[0].roomNumber}` : ''}.` : 'You have no tasks right now.', [link('Open my tasks', '/app/tasks?assignee=me')], l.slice(0, 5)); }
    if (/\b(tasks?|jobs?|open|outstanding|anything urgent|urgent|emergenc\w*)\b/.test(t)) {
      const department = DEPARTMENTS.find((d) => t.includes(departmentLabel[d].toLowerCase()) || t.includes(d.replace('_', ' ')));
      const l = ctx.tasks.list(property, { status: 'active', department }, {}).filter((x) => !/\b(urgent|emergenc)/.test(t) || ['high', 'emergency'].includes(x.priority));
      return say(l.length ? `${s(l.length, /\burgent/.test(t) ? 'urgent task' : 'open task')}${department ? ` for ${departmentLabel[department].toLowerCase()}` : ''}. First up: ${some(l.slice(0, 3).map((x) => `${lowerFirst(x.title)}${x.roomNumber ? ` in ${x.roomNumber}` : ''}`))}.` : `No ${/\burgent/.test(t) ? 'urgent' : 'open'} tasks${department ? ` for ${departmentLabel[department].toLowerCase()}` : ''}.`, [link('Open tasks', `/app/tasks${department ? `?department=${department}` : ''}`)], l.slice(0, 5));
    }
    if (/\b(on shift|working (today|now|tonight)|whos (on|here|in))\b/.test(t)) { const l = ctx.people.staffAt(property).filter((x) => x.onShift); return say(l.length ? `On shift now: ${some(l.map((x) => x.name), 10)}.` : 'Nobody is marked as on shift.'); }
    if (/\b(how are we doing|summary|today|status|overview|going on)\b/.test(t)) return say(`${o.occupancy.occupied} of ${o.occupancy.total} rooms occupied, ${s(o.tasks.active, 'open task')}${o.tasks.overdue ? ` (${o.tasks.overdue} overdue)` : ''}, ${o.tasks.doneToday} done today. ${Math.max(0, o.arrivals.expected - o.arrivals.checkedIn)} still to arrive and ${s(o.rooms.dirty, 'room')} to clean.`, [link('Open today', '/app')]);

    const guest = findGuest(property, text);
    if (guest) {
      const g = ctx.guests.get(property, guest.id);
      const prefs = Object.entries(g.preferences).slice(0, 3).map(([k, v]) => `${k.toLowerCase()}: ${v}`);
      return say(`${g.name}${g.vip ? ' (VIP)' : ''} ${g.stay.status === 'in_house' ? `is in room ${g.stay.roomNumber} until ${longDay(g.stay.checkOut)}` : `arrives on ${longDay(g.stay.checkIn)}`}. ${g.stayCount > 1 ? `Stay number ${g.stayCount}. ` : ''}${g.openTasks ? `${s(g.openTasks, 'open task')}. ` : ''}${prefs.length ? `Likes ${prefs.join(', ')}.` : ''}`.trim(), [link(g.name, `/app/guests/${g.id}`)]);
    }
    return say(`I did not find an answer to that. ${HELP}`);
  }

  function aboutRoom(property, room) {
    const tasks = db.all(`${P.TASK_SQL} WHERE t.room_id = ? AND t.status IN ${ACTIVE} ORDER BY t.created_at`, room.id).map(P.task);
    const parts = [];
    if (room.guest) parts.push(`${room.guest.name}${room.guest.vip ? ' (VIP)' : ''} is in room ${room.number} until ${longDay(room.guest.checkOut)}.`);
    parts.push(room.outOfOrder ? `Room ${room.number} is out of order${room.note ? `: ${room.note}` : ''}.` : `${room.guest ? 'It' : `Room ${room.number} is empty and`} ${HK[room.housekeeping].replace(/^is /, room.guest ? 'is ' : '')}${room.lastCleanedAt && (room.housekeeping === 'clean' || room.housekeeping === 'inspected') && Date.now() - Date.parse(room.lastCleanedAt) < 86_400_000 ? `, last cleaned at ${localTime(room.lastCleanedAt, property.timezone)}` : ''}.`);
    if (room.doNotDisturb) parts.push('Do not disturb is on.');
    if (room.arrivingToday) parts.push('A guest arrives there today.');
    parts.push(tasks.length ? `${s(tasks.length, 'open task')}: ${some(tasks.map((x) => lowerFirst(x.title)), 4)}.` : 'No open tasks.');
    return { reply: parts.join(' '), tasks, links: [link(`Room ${room.number}`, `/app/rooms?room=${room.id}`), ...(room.guest ? [link(room.guest.name, `/app/guests/${room.guest.guestId}`)] : [])] };
  }
  return { ask, iso };
};
