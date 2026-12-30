'use strict';
const P = require('./present');
const E = require('../lib/errors');
const { newId } = require('../lib/ids');
const { iso, plusMinutes, localDate, localTime, zoned, addDays, inWindow } = require('../lib/time');
const { ACTIVE, departmentLabel } = require('../lib/enums');

const DUE_MINUTES = { emergency: 5, high: 30, normal: 60, low: 240 };
/** Work that makes noise or needs the guest out of bed: it waits for the end of quiet hours unless it is urgent. */
const NOISY = new Set(['cleaning', 'reclean', 'spill', 'turnover', 'tv', 'light', 'furniture', 'shower', 'other_fault', 'blinds', 'appliance', 'window']);
/** Different words for one underlying problem. */
const KIND = { aircon: 'climate', heating: 'climate', shower: 'plumbing', leak: 'plumbing', reclean: 'cleaning' };
const ALWAYS = new Set(['reclean', 'pests', 'noise', 'smoking', 'complaint']);
const LEVELS = ['low', 'normal', 'high', 'emergency'];
const STATUS_WORDS = { open: 'Reopened', assigned: 'Assigned', in_progress: 'Started', done: 'Completed', cancelled: 'Cancelled' };

module.exports = (ctx) => {
  const { db } = ctx;
  const row = (id) => db.get(`${P.TASK_SQL} WHERE t.id = ?`, id);
  const find = (propertyId, id) => { const r = row(id); if (!r || r.property_id !== propertyId) throw E.notFound('That task'); return r; };

  const isQuiet = (property, now = new Date()) => inWindow(localTime(now, property.timezone), property.quietHoursStart, property.quietHoursEnd);
  function waitsForMorning(property, priority, issue, now = new Date()) {
    return (priority === 'low' || priority === 'normal') && NOISY.has(issue.split(':')[0]) && isQuiet(property, now);
  }
  function dueFor(property, priority, issue, now = new Date()) {
    if (waitsForMorning(property, priority, issue, now)) {
      const today = localDate(now, property.timezone);
      const date = localTime(now, property.timezone) < property.quietHoursEnd ? today : addDays(today, 1);
      return plusMinutes(zoned(date, property.quietHoursEnd, property.timezone), 90);
    }
    return plusMinutes(now, DUE_MINUTES[priority]);
  }
  const raise = (priority) => LEVELS[Math.min(LEVELS.indexOf(priority) + 1, 2)];

  function addEvent(taskId, kind, text, actor, at = iso()) {
    const e = { id: newId('evt'), task_id: taskId, kind, text, actor: actor.name, created_at: at };
    db.insert('task_events', e);
    return P.taskEvent(e);
  }

  function announce(id, type) {
    db.afterCommit(() => {
      const r = row(id);
      if (!r) return;
      ctx.hub.staff(r.property_id, { type, task: P.task(r) });
      if (r.stay_id && r.guest_title) ctx.hub.guest(r.stay_id, { type, task: P.guestTask(r) });
      if (r.room_id) ctx.rooms.announce(r.room_id);
    });
  }

  function resolveLinks(property, input) {
    let room = null; let stay = null; let guestId = input.guestId ?? null;
    if (input.roomId) {
      room = db.get('SELECT * FROM rooms WHERE id = ? AND property_id = ?', input.roomId, property.id);
      if (!room) throw E.notFound('That room');
    }
    if (input.stayId) stay = db.get('SELECT * FROM stays WHERE id = ? AND property_id = ?', input.stayId, property.id);
    else if (guestId) {
      if (!db.get('SELECT 1 FROM guests WHERE id = ? AND property_id = ?', guestId, property.id)) throw E.notFound('That guest');
      stay = db.get("SELECT * FROM stays WHERE guest_id = ? AND status IN ('in_house','booked') ORDER BY status = 'in_house' DESC, check_in LIMIT 1", guestId);
    } else if (room && !input.noGuest) stay = db.get("SELECT * FROM stays WHERE room_id = ? AND status = 'in_house'", room.id);
    if (stay) {
      guestId ??= stay.guest_id;
      if (!room && stay.status === 'in_house' && stay.room_id) room = db.get('SELECT * FROM rooms WHERE id = ?', stay.room_id);
    }
    return { room, stay, guestId };
  }

  function checkAssignee(propertyId, id) {
    const user = ctx.people.memberAt(propertyId, id);
    if (!user) throw E.invalid('That person cannot be assigned work at this hotel.');
    return user;
  }

  /** Creates a task, tells the right people and updates every open screen. */
  function create(property, input, actor) {
    return db.tx(() => {
      const now = iso();
      const priority = input.priority ?? 'normal';
      const issue = input.issue ?? 'other';
      const { room, stay, guestId } = resolveLinks(property, input);
      const assignee = input.assigneeId ? checkAssignee(property.id, input.assigneeId) : null;
      const { next_task_ref: n } = db.get('UPDATE properties SET next_task_ref = next_task_ref + 1 WHERE id = ? RETURNING next_task_ref', property.id);
      const id = newId('tsk');
      db.insert('tasks', {
        id, property_id: property.id, ref: `T-${n - 1}`, title: input.title, description: input.description ?? '',
        department: input.department, priority, status: assignee ? 'assigned' : 'open', source: input.source ?? 'staff', issue, auto_routed: input.autoRouted ? 1 : 0,
        room_id: room?.id ?? null, guest_id: guestId, stay_id: stay?.id ?? null, assignee_id: assignee?.id ?? null,
        guest_title: input.guestTitle ?? null, guest_text: input.guestText ?? null, repeat_of: input.repeatOf ?? null,
        created_at: now, due_at: input.dueAt === undefined || input.dueAt === null ? dueFor(property, priority, issue) : input.dueAt,
        started_at: null, completed_at: null, touched_at: actor.simulated ? null : now,
      });
      addEvent(id, 'created', input.createdText ?? (actor.kind === 'guest' ? `Requested by ${actor.name}` : `Created by ${actor.name}`), actor, now);
      if (assignee) addEvent(id, 'assigned', `Assigned to ${assignee.name}`, actor, now);
      const task = P.task(row(id));
      ctx.log.activity(property.id, actor, input.activityText ?? `${actor.kind === 'guest' ? 'Asked for' : 'Created'}: ${task.title}`, task.roomNumber);
      notifyNew(property, task, assignee, actor);
      announce(id, 'task.created');
      return task;
    });
  }

  const place = (task) => (task.roomNumber ? `Room ${task.roomNumber}` : task.guestName ?? 'No room given');
  const linkTo = (task) => `/app/tasks?task=${task.id}`;
  function notifyNew(property, task, assignee, actor) {
    if (task.priority === 'emergency') {
      const departments = [...new Set(['security', 'front_desk', task.department])];
      const people = ctx.notify.peopleIn(property, departments, { managers: 'all' });
      ctx.notify.users(people, property.id, { title: `Emergency: ${task.title}`, body: `${place(task)}. ${task.description}`.trim(), kind: 'alert', link: linkTo(task) }, { sendPush: true, urgent: true });
      return;
    }
    const people = (assignee ? [assignee.id] : ctx.notify.peopleIn(property, [task.department])).filter((id) => id !== actor.id);
    ctx.notify.users(people, property.id, { title: assignee ? `Assigned to you: ${task.title}` : task.title, body: `${place(task)} · ${departmentLabel[task.department]}`.replace(' · ', ', '), kind: 'task', link: linkTo(task) },
      { sendPush: !!assignee || task.priority === 'high' });
  }

  function update(property, id, patch, actor) {
    return db.tx(() => {
      const before = find(property.id, id);
      const now = iso();
      const set = {};
      const events = [];
      let assignee;
      if (patch.title !== undefined && patch.title !== before.title) { set.title = patch.title; events.push(['note', `Renamed to "${patch.title}"`]); }
      if (patch.description !== undefined && patch.description !== before.description) { set.description = patch.description; events.push(['note', 'Updated the description']); }
      if (patch.dueAt !== undefined && patch.dueAt !== before.due_at) { set.due_at = patch.dueAt; events.push(['note', patch.dueAt ? `Due time changed to ${localTime(patch.dueAt, property.timezone)}` : 'Due time removed']); }
      if (patch.department && patch.department !== before.department) { set.department = patch.department; events.push(['note', `Moved to ${departmentLabel[patch.department]}`]); }
      if (patch.priority && patch.priority !== before.priority) {
        set.priority = patch.priority;
        const up = LEVELS.indexOf(patch.priority) > LEVELS.indexOf(before.priority);
        events.push([up ? 'escalated' : 'note', `Priority ${up ? 'raised' : 'lowered'} to ${patch.priority}`]);
        const sooner = plusMinutes(now, DUE_MINUTES[patch.priority]);
        if (up && patch.dueAt === undefined && before.due_at && before.due_at > sooner) set.due_at = sooner;
      }

      let status = patch.status ?? before.status;
      let assigneeId = before.assignee_id;
      if (patch.assigneeId !== undefined) {
        assigneeId = patch.assigneeId;
        if (assigneeId) {
          assignee = checkAssignee(property.id, assigneeId);
          if (patch.status === undefined && status === 'open') status = 'assigned';
        } else if (patch.status === undefined && (status === 'assigned' || status === 'in_progress')) status = 'open';
      }
      // Starting or taking a task without naming anyone means the person who pressed the button.
      if ((status === 'in_progress' || status === 'assigned') && !assigneeId) {
        if (actor.kind === 'staff' && actor.id) { assigneeId = actor.id; assignee = { id: actor.id, name: actor.name }; } else status = 'open';
      }
      if (status === 'open' && patch.status === 'open' && patch.assigneeId === undefined) assigneeId = null;
      if (assigneeId !== before.assignee_id) {
        set.assignee_id = assigneeId;
        events.push(['assigned', assigneeId ? `Assigned to ${assignee.name}` : 'Unassigned']);
      }
      if (status !== before.status) {
        set.status = status;
        if (status !== 'assigned' || assigneeId === before.assignee_id) events.push(['status', STATUS_WORDS[status]]);
        if (status === 'in_progress') set.started_at = before.started_at ?? now;
        if (status === 'done') { set.completed_at = now; set.started_at = before.started_at ?? now; }
        if (status === 'cancelled') set.completed_at = null;
        if (P.isActive(status)) set.completed_at = null;
        if (status === 'open' || status === 'assigned') set.started_at = null;
      }
      if (!Object.keys(set).length) return P.task(before);
      if (!actor.simulated) set.touched_at = now;
      db.update('tasks', id, set);
      for (const [kind, text] of events) addEvent(id, kind, text, actor, now);

      const after = row(id);
      const task = P.task(after);
      if (set.status) {
        ctx.log.activity(property.id, actor, `${{ done: 'Completed', in_progress: 'Started', cancelled: 'Cancelled', assigned: 'Took on', open: 'Reopened' }[status]}: ${task.title}`, task.roomNumber);
        followRoom(property, after, status, actor);
        if (after.guest_title && after.stay_id && (status === 'in_progress' || status === 'done')) {
          ctx.notify.guest(after.stay_id, { title: status === 'done' ? 'All done' : 'On the way', body: status === 'done' ? `${after.guest_title}: finished.` : `${after.guest_title}: we have started on this.`, link: '/stay/requests' });
        }
      }
      if (assignee && assignee.id !== actor.id && assigneeId !== before.assignee_id && P.isActive(status)) {
        ctx.notify.users([assignee.id], property.id, { title: `Assigned to you: ${task.title}`, body: place(task), kind: 'task', link: linkTo(task) }, { sendPush: true, urgent: task.priority === 'emergency' });
      } else if ((set.priority || set.department) && P.isActive(status)) {
        if (set.priority === 'emergency') notifyNew(property, task, null, actor);
        else if (set.department || set.priority === 'high') {
          const people = (assigneeId && !set.department ? [assigneeId] : ctx.notify.peopleIn(property, [task.department])).filter((u) => u !== actor.id);
          ctx.notify.users(people, property.id, { title: set.department ? `Moved to your team: ${task.title}` : `Now high priority: ${task.title}`, body: place(task), kind: 'task', link: linkTo(task) });
        }
      }
      announce(id, 'task.updated');
      return task;
    });
  }

  /** A turnover task and the state of its room are two views of the same work. */
  function followRoom(property, t, status, actor) {
    if (t.issue !== 'turnover' || !t.room_id) return;
    const room = db.get('SELECT housekeeping FROM rooms WHERE id = ?', t.room_id);
    if (status === 'in_progress' && room.housekeeping === 'dirty') ctx.rooms.setHousekeeping(property, t.room_id, 'cleaning', actor);
    if (status === 'done' && (room.housekeeping === 'dirty' || room.housekeeping === 'cleaning')) ctx.rooms.setHousekeeping(property, t.room_id, 'clean', actor);
  }

  function addNote(property, id, text, actor) {
    return db.tx(() => {
      const t = find(property.id, id);
      const event = addEvent(id, 'note', text, actor);
      if (!actor.simulated) db.run('UPDATE tasks SET touched_at = ? WHERE id = ?', iso(), id);
      if (t.assignee_id && t.assignee_id !== actor.id && P.isActive(t.status)) {
        ctx.notify.users([t.assignee_id], property.id, { title: `Note on ${t.ref}: ${t.title}`, body: text, kind: 'task', link: linkTo(t) });
      }
      announce(id, 'task.updated');
      return event;
    });
  }
  /** Raises a task that is being chased or has gone past its time. */
  function escalate(property, id, text, actor, { bump = true } = {}) {
    return db.tx(() => {
      const t = find(property.id, id);
      const priority = bump ? raise(t.priority) : t.priority;
      if (LEVELS.indexOf(priority) > LEVELS.indexOf(t.priority)) db.run('UPDATE tasks SET priority = ?, touched_at = ? WHERE id = ?', priority, iso(), id);
      addEvent(id, 'escalated', text, actor);
      const people = t.assignee_id ? [t.assignee_id] : ctx.notify.peopleIn(property, [t.department]);
      ctx.notify.users([...people, ...ctx.notify.peopleIn(property, [], { managers: true })], property.id, { title: `${text}: ${t.title}`, body: place(P.task(t)), kind: 'alert', link: linkTo(t) }, { sendPush: true });
      announce(id, 'task.updated');
      return P.task(row(id));
    });
  }

  function list(property, q, viewer) {
    const where = ['t.property_id = ?']; const args = [property.id];
    const status = q.status ?? 'active';
    if (status === 'active') where.push(`t.status IN ${ACTIVE}`);
    if (status === 'done') where.push("t.status IN ('done','cancelled')");
    if (q.department) { where.push('t.department = ?'); args.push(q.department); }
    if (q.roomId) { where.push('t.room_id = ?'); args.push(q.roomId); }
    if (q.assignee) { where.push('t.assignee_id = ?'); args.push(q.assignee === 'me' ? viewer.id : q.assignee); }
    if (q.q) {
      const like = `%${q.q.replace(/[\\%_]/g, '\\$&')}%`;
      where.push("(t.title LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\' OR t.ref LIKE ? ESCAPE '\\' OR r.number LIKE ? ESCAPE '\\' OR g.first_name || ' ' || g.last_name LIKE ? ESCAPE '\\')");
      args.push(like, like, like, like, like);
    }
    const order = status === 'done' ? 'COALESCE(t.completed_at, t.created_at) DESC'
      : status === 'all' ? 't.created_at DESC'
        : "CASE t.priority WHEN 'emergency' THEN 0 ELSE 1 END, COALESCE(t.due_at, '9999'), t.created_at";
    return db.all(`${P.TASK_SQL} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ?`, ...args, status === 'active' ? 1000 : 200).map(P.task);
  }

  return {
    create, update, addNote, addEvent, escalate, list, find, row, isQuiet, waitsForMorning, dueFor, raise, announce, DUE_MINUTES,
    get(property, id) {
      const r = find(property.id, id);
      return { ...P.task(r), events: db.all('SELECT * FROM task_events WHERE task_id = ? ORDER BY created_at, rowid', id).map(P.taskEvent) };
    },
    forRoom: (roomId) => db.all(`${P.TASK_SQL} WHERE t.room_id = ? AND (t.status IN ${ACTIVE} OR t.created_at > ?) ORDER BY t.status IN ${ACTIVE} DESC, t.created_at DESC LIMIT 50`, roomId, plusMinutes(new Date(), -14 * 1440)).map(P.task),
    forGuest: (guestId) => db.all(`${P.TASK_SQL} WHERE t.guest_id = ? ORDER BY t.status IN ${ACTIVE} DESC, t.created_at DESC LIMIT 100`, guestId).map(P.task),
    /** The requests a guest made on this stay, in the words they used. */
    forStay: (stayId) => db.all(`${P.TASK_SQL} WHERE t.stay_id = ? AND t.guest_title IS NOT NULL ORDER BY t.created_at DESC LIMIT 100`, stayId).map(P.guestTask),

    /**
     * Looks for the same kind of trouble in the same room within a day: a TV fault after a kettle fault is not a repeat.
     * Faults and complaints count every time. Ordering more towels or a second meal only counts when the first
     * has not arrived yet or the guest says they are asking again.
     */
    findRepeat(roomId, department, issue, again = false) {
      if (!roomId || !['maintenance', 'housekeeping', 'food_beverage', 'guest_relations', 'security'].includes(department)) return null;
      const kind = KIND[issue] ?? issue;
      const rows = db.all(`${P.TASK_SQL} WHERE t.room_id = ? AND t.department = ? AND t.created_at > ? AND t.status != 'cancelled' AND t.source != 'predicted' AND t.issue NOT IN ('turnover','follow_up') ORDER BY t.created_at DESC LIMIT 20`,
        roomId, department, plusMinutes(new Date(), -1440));
      // "It has stopped working again" names nothing, so it means whatever was reported last.
      if (issue === 'other_fault' || issue === 'other') return again ? rows[0] ?? null : null;
      const same = rows.find((r) => (KIND[r.issue] ?? r.issue) === kind);
      if (!same) return null;
      return department === 'maintenance' || ALWAYS.has(issue) || again || P.isActive(same.status) ? same : null;
    },

    /** Called every minute: anything newly past its time is raised once. */
    sweepOverdue() {
      const now = iso();
      const late = db.all(`SELECT t.id, t.property_id FROM tasks t WHERE t.status IN ${ACTIVE} AND t.due_at < ? AND t.due_at > ?
        AND NOT EXISTS (SELECT 1 FROM task_events e WHERE e.task_id = t.id AND e.kind = 'escalated' AND e.text = 'Past its time') LIMIT 50`, now, plusMinutes(now, -1440));
      for (const t of late) escalate(ctx.people.getProperty(t.property_id), t.id, 'Past its time', { kind: 'system', name: 'HotelOS' }, { bump: false });
      return late.length;
    },
  };
};
