'use strict';
/**
 * Suggests things to do for a guest before they ask, from what they told us and what they did on earlier stays.
 * Only personal evidence counts: a first-time guest with no preferences gets no suggestions.
 * Returns plain objects; nothing happens until a person accepts one.
 */
const { lowerFirst } = require('../lib/text');
const RULES = [
  { rule: 'pillow', key: /pillow|bedding|duvet|mattress/i, department: 'housekeeping', issue: 'bedding', title: (v) => `Set out their pillow choice: ${v}` },
  { rule: 'temperature', key: /temperature|climate|air ?con|heating/i, department: 'maintenance', title: (v, here) => (here ? `Check the room is holding ${v}` : `Set the room to ${v} before they arrive`) },
  { rule: 'diet', key: /diet|allerg|food/i, department: 'food_beverage', title: (v) => `Tell the kitchen: ${v}` },
  { rule: 'drink', key: /drink|coffee|tea|wine|minibar|water/i, department: 'food_beverage', title: (v) => `Put their usual in the room: ${v}` },
  { rule: 'newspaper', key: /newspaper|paper|reading/i, department: 'concierge', title: (v) => `Leave ${/^the /i.test(v) ? v : `the ${v}`} outside the door each morning` },
  { rule: 'room', key: /^(room|floor|location|view|quiet)/i, department: 'front_desk', title: (v) => `Check the room fits: ${v}` },
  { rule: 'occasion', key: /occasion|anniversary|birthday|celebrat/i, department: 'guest_relations', title: (v) => `Mark the occasion: ${v}` },
  { rule: 'housekeeping_time', key: /housekeeping|cleaning|turndown/i, department: 'housekeeping', title: (v) => `Clean at the time they like: ${v}` },
  { rule: 'transport', key: /transport|taxi|transfer|car/i, department: 'concierge', title: (v) => `Offer to arrange transport: ${v}` },
];
/** Repeated requests on past stays, by issue. */
const HABITS = {
  towels: ['housekeeping', 'Leave extra towels in the room', 'extra towels'], bedding: ['housekeeping', 'Leave extra pillows in the room', 'extra bedding'],
  toiletries: ['housekeeping', 'Top up the toiletries before they arrive', 'more toiletries'], late_checkout: ['front_desk', 'Offer a late checkout', 'a late checkout'],
  taxi: ['concierge', 'Offer to book their taxi for departure', 'a taxi'], wake_up: ['front_desk', 'Ask if they would like their usual wake-up call', 'a wake-up call'],
  room_service: ['food_beverage', 'Send up the room service menu with their usual order noted', 'room service'], cot: ['housekeeping', 'Set up a cot before they arrive', 'a cot'],
  spa: ['spa', 'Hold a spa slot for them', 'a spa treatment'], restaurant: ['food_beverage', 'Hold a table for them on the first evening', 'a table for dinner'],
};
const TIMES = ['', 'once', 'twice', 'three times', 'four times', 'five times'];

/** history: [{ issue, stay_id }] requests on earlier stays. faults: maintenance titles from the last stay. */
function predict({ firstName, preferences, accessibility, stayCount, history, lastStayFaults, lastRating, nights, inHouse = false, thisStay = new Set() }) {
  const out = [];
  for (const [key, value] of Object.entries(preferences)) {
    const r = RULES.find((x) => x.key.test(key));
    if (!r || !value || thisStay.has(r.issue) || out.some((o) => o.rule === r.rule) || /^(no|none|any|no preference)$/i.test(value)) continue;
    out.push({ rule: r.rule, department: r.department, title: r.title(value, inHouse), reason: `${firstName}'s profile says "${key}: ${value}".` });
  }
  const perIssue = new Map();
  for (const h of history) { const kind = h.issue.split(':')[0]; perIssue.set(kind, (perIssue.get(kind) ?? new Set()).add(h.stay_id)); }
  for (const [issue, stays] of perIssue) {
    if (!HABITS[issue] || stays.size < 2 || thisStay.has(issue)) continue; // once is chance, twice is a habit
    const [department, title, words] = HABITS[issue];
    out.push({ rule: `habit_${issue}`, department, title, reason: `${firstName} asked for ${words} on ${stays.size === 2 ? 'two' : stays.size} earlier stays.` });
  }
  if (lastStayFaults.length && !inHouse) {
    out.push({ rule: 'last_faults', department: 'maintenance', title: 'Test the room before they arrive', reason: `On the last stay ${firstName} reported ${lastStayFaults.length === 1 ? 'a problem' : `problems ${TIMES[lastStayFaults.length] ?? 'several times'}`}: ${lowerFirst(lastStayFaults[0])}.` });
  }
  if (lastRating !== null && lastRating <= 3) out.push({ rule: 'recover', department: 'guest_relations', title: 'Greet them in person and make this stay better', reason: `${firstName} rated the last stay ${lastRating} out of 5.` });
  if (stayCount >= 4 && nights >= 2) out.push({ rule: 'loyal', department: 'guest_relations', title: 'Leave a handwritten welcome back card', reason: `This is stay number ${stayCount + 1} with us.` });
  if (accessibility) out.push({ rule: 'access', department: 'front_desk', title: 'Check the room meets their access needs', reason: `Noted on the profile: ${accessibility}` });
  return out.slice(0, 5);
}
module.exports = { predict };
