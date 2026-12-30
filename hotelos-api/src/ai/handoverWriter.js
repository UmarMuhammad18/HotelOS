'use strict';
/** Writes the shift note from real rows. Reads like a colleague wrote it: urgent first, then people, then rooms. */
const { lowerFirst } = require('../lib/text');
const { departmentLabel } = require('../lib/enums');

const NEXT = { morning: 'afternoon', afternoon: 'night', night: 'morning' };
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const num = (n) => WORDS[n] ?? String(n);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const join = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);
const many = (n, one, more = `${one}s`) => `${num(n)} ${n === 1 ? one : more}`;
const lower = lowerFirst;
const minutesWords = (m) => (m < 1 ? 'less than a minute' : m === 1 ? '1 minute' : m < 60 ? `${m} minutes` : m < 90 ? 'an hour' : m < 1440 ? `${Math.round(m / 60)} hours` : m < 2880 ? 'a day' : `${Math.round(m / 1440)} days`);

/** The note in brackets after an arriving guest's name. Erasing a guest removes exactly this text. */
const aside = (a) => (a.note ? ` (${lower(a.note.split('. ').slice(0, 2).join('. ').replace(/\.$/, ''))})` : '');

function describe(task, now) {
  const where = task.roomNumber ? `room ${task.roomNumber}` : task.guestName ?? 'a public area';
  const who = task.guestName && task.roomNumber ? ` (${task.guestName})` : '';
  const state = task.status === 'in_progress' && task.assignee ? `${task.assignee.name.split(' ')[0]} is on it`
    : task.assignee ? `it is with ${task.assignee.name.split(' ')[0]} but not started` : 'nobody has picked it up yet';
  const late = task.overdue ? `, ${minutesWords(Math.max(1, Math.round((now - Date.parse(task.dueAt)) / 60_000)))} past its time` : '';
  return `${where}${who}: ${lower(task.title)}; ${state}${late}`;
}

/**
 * d = { shift, propertyName, now, occupied, total, tasks, arrivals, flags, doneThisShift, medianMinutes, rooms: {ready, dirty, cleaning}, suggestions, unread, note }
 */
function writeHandover(d) {
  const paragraphs = [];
  const now = d.now.getTime();
  const open = d.tasks;
  const overdue = open.filter((t) => t.overdue);
  const emergencies = open.filter((t) => t.priority === 'emergency');
  const urgent = open.filter((t) => t.priority !== 'emergency' && (t.priority === 'high' || t.overdue)).slice(0, 4);

  let opening = `Handing over from the ${d.shift} shift to the ${NEXT[d.shift]} team. `;
  opening += d.occupied === 0 ? 'The house is empty right now. ' : `We have ${d.occupied} of ${d.total} rooms occupied`;
  if (d.occupied) opening += open.length ? ` and ${many(open.length, 'task')} still open${overdue.length ? `, ${num(overdue.length)} of them past ${overdue.length === 1 ? 'its' : 'their'} time` : ', all within time'}.` : ' and nothing left open.';
  if (d.doneThisShift) opening += ` The team closed ${many(d.doneThisShift, 'task')} this shift${d.medianMinutes !== null ? `, with a typical request taking ${minutesWords(d.medianMinutes)}` : ''}.`;
  paragraphs.push(opening.trim());

  if (emergencies.length) paragraphs.push(`Please start here. ${cap(many(emergencies.length, 'emergency is', 'emergencies are'))} still open: ${emergencies.map((t) => describe(t, now)).join('. Also ')}.`);
  if (urgent.length) {
    const [first, ...rest] = urgent;
    let text = `${emergencies.length ? 'After that, the' : 'The'} most pressing job is ${describe(first, now)}.`;
    if (rest.length) text += ` Then ${rest.map((t) => describe(t, now)).join('. Next, ')}.`;
    paragraphs.push(text);
  } else if (open.length && !emergencies.length) {
    const counts = [...open.reduce((m, t) => m.set(t.department, (m.get(t.department) ?? 0) + 1), new Map())].sort((a, b) => b[1] - a[1]).slice(0, 3);
    paragraphs.push(`Nothing is urgent. The open work sits mostly with ${join(counts.map(([dep, n]) => `${departmentLabel[dep].toLowerCase()} (${n})`))}.`);
  }

  if (d.flags.length) {
    const [a, ...more] = d.flags.slice(0, 5).map((f) => (f.roomNumber ? `room ${f.roomNumber}: ${lower(f.text)}` : lower(f.text)));
    paragraphs.push(`A few things to be aware of. ${cap(a)}${/[.!?]$/.test(a) ? '' : '.'}${more.map((m) => ` ${cap(m)}${/[.!?]$/.test(m) ? '' : '.'}`).join('')}`);
  }

  const due = [['today', d.arrivals.filter((a) => !a.tomorrow)], ['tomorrow', d.arrivals.filter((a) => a.tomorrow)]];
  if (!due[0][1].length) paragraphs.push('Everyone due today has arrived.');
  for (const [when, arrivals] of due) {
    if (!arrivals.length) continue;
    const vips = arrivals.filter((a) => a.vip);
    const noted = arrivals.filter((a) => a.note && !a.vip).slice(0, 3);
    const unassigned = arrivals.filter((a) => !a.roomNumber).length;
    let text = when === 'today' ? `${cap(many(arrivals.length, 'guest is', 'guests are'))} still to arrive today. ` : `${cap(many(arrivals.length, 'guest arrives', 'guests arrive'))} tomorrow, ${d.tomorrowName}. `;
    const name = (a) => `${a.guestName}${a.roomNumber ? ` in ${a.roomNumber}` : ''}`;
    if (vips.length) text += `${join(vips.slice(0, 4).map((a) => name(a) + aside(a)))} ${vips.length === 1 ? 'is a VIP' : 'are VIPs'}. `;
    if (noted.length) text += `${noted.length === 1 ? 'One other has a note' : 'Some others have notes'} on file: ${join(noted.map((a) => name(a) + aside(a)))}. `.replace('One other has', vips.length ? 'One other has' : 'One has').replace('Some others have', vips.length ? 'Some others have' : 'Some have');
    if (unassigned) text += `${cap(many(unassigned, 'booking'))} still ${unassigned === 1 ? 'needs' : 'need'} a room.`;
    paragraphs.push(text.trim());
  }

  const waiting = d.rooms.dirty + d.rooms.cleaning;
  let last = `${d.rooms.ready ? `${cap(many(d.rooms.ready, 'room is', 'rooms are'))} clean and empty${due[0][1].length ? ` for today's ${many(due[0][1].length, 'remaining arrival')}` : ''}` : 'No clean rooms are free at the moment'}${waiting ? `, and ${many(waiting, 'more needs', 'more need')} cleaning` : ''}.`;
  if (d.unread) last += ` ${cap(many(d.unread, 'guest message is', 'guest messages are'))} waiting for a reply in the inbox.`;
  if (d.suggestions) last += ` If you get a quiet moment, there ${d.suggestions === 1 ? 'is one suggestion' : `are ${num(d.suggestions)} suggestions`} to look at for guests in house or arriving.`;
  paragraphs.push(last);
  return paragraphs.join('\n\n');
}
module.exports = { writeHandover, aside };
