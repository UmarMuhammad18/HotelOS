'use strict';
/** What guests write, and what happens because of it. */
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { boot, sleep, departedGuests } = require('./helpers');
const { classify, parseTime, replyLanguage } = require('../src/ai/classify');
const { readPlan } = require('../src/ai/advisor');
const { zoned, plusMinutes } = require('../src/lib/time');

// [text, kind, detail] where detail is the emergency type, the departments, or the question topic
const EMERGENCY = [
  ['There is a fire in my bathroom', 'fire'], ['Fire!!', 'fire'], ['No one is here and there is a fire', 'fire'], ['I can smell smoke in the corridor', 'smoke'], ['the smoke alarm is going off', 'smoke'], ['My husband has chest pains', 'medical'], ["I can't breathe", 'medical'], ['Please call an ambulance', 'medical'],
  ['My friend collapsed', 'medical'], ['I need a doctor', 'medical'], ['I broke my arm', 'medical'], ['I smell gas', 'gas'], ['water is pouring through the ceiling', 'flood'], ['We are stuck in the lift', 'trapped'], ['There is a man with a knife in the corridor', 'threat'], ['someone is trying to get into my room', 'threat'], ['help me!', 'other'],
  ['Au secours, il y a le feu', 'fire'], ['Es brennt im Zimmer', 'fire'], ['Hay fuego en el pasillo', 'fire'], ['ho bisogno di un medico', 'medical'],
];
const NOT_EMERGENCY = [
  'Is there a fire place in the lounge?', 'can you light the fire in the lounge', 'Can I smoke on the balcony?', 'The bill nearly gave me a heart attack', 'My suitcase is stuck in the lift', 'Can I have a knife and fork please', 'There is no fire, sorry, false alarm', 'it was not a fire', 'What do we do in case of fire?', 'Where is the emergency exit?',
  'That burger was fire', 'is there a doctor nearby?', 'the table has a broken leg', 'is the fire alarm test today?', "don't call the police, it's fine", 'we just followed the signs to the spa, lovely', 'Can you help me?', 'the smoke detector keeps beeping', 'this is not an emergency but the tap is dripping', 'there was a fire alarm last night, what happened?',
];
const TASKS = [
  ['The AC is broken', 'maintenance'], ['no hot water', 'maintenance'], ['the room is freezing', 'maintenance'], ['La climatisation ne marche pas', 'maintenance'], ['Die Heizung ist kaputt', 'maintenance'], ['El aire acondicionado no funciona', 'maintenance'], ['The kettle does not work', 'maintenance'], ['It has stopped working again', 'maintenance'], ['The shower is not working again', 'maintenance'], ['The TV is no longer working', 'maintenance'], ['wifi is really slow', 'maintenance'],
  ['Can we have two extra towels please', 'housekeeping'], ['Towels', 'housekeeping'], ['Pouvez-vous apporter des serviettes ?', 'housekeeping'], ['Könnten wir bitte Handtücher bekommen', 'housekeeping'], ['necesito toallas por favor', 'housekeeping'], ['Il bagno è sporco', 'housekeeping'], ['Please do not clean the room today', 'housekeeping'], ['There is broken glass on the floor', 'housekeeping'],
  ['My toilet is blocked and could I get more pillows', 'maintenance,housekeeping'], ['Club sandwich and fries to the room please', 'food_beverage'], ['Can you book a taxi to Heathrow for 6am', 'concierge'], ['Wake me up at 6:30 please', 'front_desk'], ['Could we check out a bit later, maybe 1pm?', 'front_desk'], ['I lost my key', 'front_desk'], ['help me with my bags please', 'front_desk'],
  ['The people in the next room are having a loud party', 'security'], ['My wallet has been stolen', 'security'], ['Someone is smoking next door', 'security'], ['This is unacceptable, I want to speak to a manager', 'guest_relations'], ['I would like to book a massage tomorrow', 'spa'],
];
const TALK = [['thanks!', 'thanks'], ['Thanks for the towels!', 'thanks'], ['Ok great', 'chat'], ['Hello', 'chat'], ['Breakfast was lovely', 'thanks'], ['the ac is working again, thanks', 'thanks'], ['The room is very clean, thank you', 'thanks'], ["we don't need more towels", 'chat'], ["never mind, don't need it", 'cancel'], ['Where are my towels?', 'chase'], ['What time is breakfast?', 'question'], ['do you have a spa?', 'question'], ['whats the wifi password?', 'question'], ['I am allergic to nuts', 'chat']];

test(`the classifier reads ${EMERGENCY.length + NOT_EMERGENCY.length + TASKS.length + TALK.length} phrases the way a person would`, () => {
  for (const [text, type] of EMERGENCY) { const r = classify(text); assert.equal(r.kind, 'emergency', text); assert.equal(r.emergency, type, text); assert.equal(r.items[0].priority, 'emergency'); }
  for (const text of NOT_EMERGENCY) assert.notEqual(classify(text).kind, 'emergency', text);
  for (const [text, departments] of TASKS) { const r = classify(text); assert.equal(r.kind, 'tasks', text); assert.equal(r.items.map((i) => i.department).join(), departments, text); }
  for (const [text, kind] of TALK) { const r = classify(text); assert.equal(r.kind, kind, text); assert.equal(r.items.length, 0, text); }
  for (const text of ['', '   ', '🙂', '我需要毛巾', 'a'.repeat(5000), '((((', '%s\\']) assert.doesNotThrow(() => classify(text));
});
test('times and languages', () => {
  for (const [text, time] of [['7am', '07:00'], ['at 6:30', '06:30'], ['half past 7', '07:30'], ['19h30', '19:30'], ['um 7', '07:00'], ['tomorrow at 7pm', '19:00'], ['noon', '12:00'], ['for 2 people', null]]) assert.equal(parseTime(text), time, text);
  assert.equal(replyLanguage('Il bagno è sporco, può venire qualcuno per favore', 'en'), 'it'); assert.equal(replyLanguage('Asciugamani', 'it'), 'it'); assert.equal(replyLanguage('Could I have towels please', 'fr'), 'en');
});

let app; let ctx; let guest; let staff; let property;
const say = async (text) => { const r = await guest.post('/guest/messages', { text }); assert.equal(r.status, 201, JSON.stringify(r.data)); return r.data; };
before(async () => { app = await boot({}, {}, { demoHistoryDays: 12 }); ctx = app.ctx; guest = app.client((await app.as('guest')).token); staff = app.client((await app.as('staff')).token); });
after(() => app.close());
beforeEach(() => {
  ctx.db.run("DELETE FROM tasks WHERE room_id = 'rm_l506'"); ctx.db.run("DELETE FROM messages WHERE stay_id = 'sty_demo_james'");
  ctx.db.run("UPDATE properties SET quiet_hours_start = '00:00', quiet_hours_end = '00:00'"); property = ctx.people.getProperty('prp_london');
});
const roomTasks = () => ctx.db.all("SELECT * FROM tasks WHERE room_id = 'rm_l506' ORDER BY rowid");

test('a request becomes one task and a useful reply', async () => {
  const r = await say('Could we have two more towels please');
  assert.equal(r.task.title, 'Bring 2 towels'); assert.match(r.messages[1].text, /housekeeping/); assert.equal(r.messages[0].taskId, r.task.id);
  const [t] = roomTasks(); assert.equal(t.department, 'housekeeping'); assert.equal(t.source, 'guest'); assert.equal(t.auto_routed, 1);
});
test('small talk and questions never create tasks', async () => {
  for (const text of ['thanks!', 'Ok great', 'What time is breakfast?', 'whats the wifi password?', 'See you later']) assert.equal((await say(text)).task, undefined, text);
  assert.equal(roomTasks().length, 0);
  assert.match((await say('whats the wifi password?')).messages[1].text, new RegExp(property.wifiPassword));
});
test('an emergency alerts security, the front desk and managers', async () => {
  const r = await say('There is smoke coming from the bathroom fan');
  assert.equal(r.task.priority, 'emergency'); assert.match(r.messages[1].text, /999/);
  const told = ctx.db.all("SELECT DISTINCT u.department, u.role FROM notifications n JOIN users u ON u.id = n.user_id WHERE n.title LIKE 'Emergency%' AND n.link LIKE ?", `%${r.task.id}`);
  assert.ok(told.some((u) => u.department === 'security')); assert.ok(told.some((u) => u.department === 'front_desk')); assert.ok(told.some((u) => u.role === 'manager'));
});
test('the same problem twice in a day is raised and guest relations hear about it', async () => {
  const first = await say('The TV is not working'); assert.equal(first.task.priority, 'normal');
  const second = await say('The TV is broken'); assert.equal(second.task.priority, 'high'); assert.match(second.messages[1].text, /more than once/);
  const all = roomTasks(); assert.equal(all[1].repeat_of, all[0].id); assert.equal(all[2].department, 'guest_relations');
  await say('TV still not working'); assert.equal(roomTasks().filter((t) => t.issue === 'follow_up').length, 1, 'one follow-up is enough');
});
test('different problems in the same room are not a repeat', async () => {
  await say('The TV is not working');
  const kettle = await say('The kettle does not work'); assert.equal(kettle.task.priority, 'normal'); assert.doesNotMatch(kettle.messages[1].text, /more than once/);
  await say('The hair dryer is broken');
  assert.ok(roomTasks().every((t) => t.repeat_of === null)); assert.equal(roomTasks().length, 3);
  await say('It has stopped working again'); assert.equal(roomTasks().some((t) => t.repeat_of !== null), true, '"again" points at the last fault');
});
test('ordering twice is not a complaint, unless the first order never came', async () => {
  const order = await say('Two club sandwiches please'); await staff.patch(`/tasks/${order.task.id}`, { status: 'done' });
  assert.equal((await say('A bottle of red wine please')).task.priority, 'normal'); assert.ok(roomTasks().every((t) => !t.repeat_of));
  await say('Could we have towels please'); assert.equal((await say('Could we have towels please')).task.priority, 'high');
});
test('a problem from two days ago does not count', async () => {
  const r = await say('No hot water'); ctx.db.run('UPDATE tasks SET created_at = ? WHERE id = ?', plusMinutes(new Date(), -1500), r.task.id);
  await say('No hot water'); assert.ok(roomTasks().every((t) => !t.repeat_of));
});
test('asking where something is chases it instead of ordering again', async () => {
  await say('Could we have towels please'); const r = await say('Where are my towels?');
  assert.equal(roomTasks().length, 1); assert.equal(roomTasks()[0].priority, 'high'); assert.match(r.messages[1].text, /chased housekeeping/);
});
test('two needs in one message make two tasks', async () => { await say('My toilet is blocked and could I get more pillows'); assert.deepEqual(roomTasks().map((t) => t.department), ['maintenance', 'housekeeping']); });
test('quiet hours hold back noisy work but not urgent work', async () => {
  ctx.db.run("UPDATE properties SET quiet_hours_start = '22:00', quiet_hours_end = '07:00'"); const p = ctx.people.getProperty('prp_london');
  const night = zoned('2026-03-10', '23:30', 'Europe/London');
  assert.equal(ctx.tasks.dueFor(p, 'normal', 'tv', night), '2026-03-11T08:30:00.000Z'); assert.equal(ctx.tasks.dueFor(p, 'high', 'hot_water', night), '2026-03-11T00:00:00.000Z'); assert.equal(ctx.tasks.dueFor(p, 'normal', 'towels', night), '2026-03-11T00:30:00.000Z');
  assert.equal(ctx.tasks.dueFor(p, 'normal', 'tv', zoned('2026-03-10', '14:00', 'Europe/London')), '2026-03-10T15:00:00.000Z');
});
test('emergencies hidden in a request form are still emergencies', async () => { const t = (await guest.post('/guest/requests', { kind: 'maintenance', details: 'sparks and there is smoke coming out of the socket' })).data; assert.equal(t.priority, 'emergency'); });
test('replies follow the language of the message', async () => { assert.match((await say('Il bagno è sporco, può venire qualcuno per favore?')).messages[1].text, /Ricevuto/); });

test('staff questions and reports', async () => {
  const ask = async (text) => (await staff.post('/assistant', { text })).data;
  const made = await ask('AC broken in 206'); assert.equal(made.tasks[0].roomNumber, '206'); assert.equal(made.tasks[0].source, 'staff'); assert.match(made.reply, /206/);
  assert.match((await ask('which rooms are ready?')).reply, /ready/); assert.equal((await ask('which rooms are ready?')).tasks.length, 0);
  assert.match((await ask('who is in 506?')).reply, /James Harrington/); assert.match((await ask('Tell me about Harrington')).reply, /506/);
  assert.match((await ask('AC broken in 999')).reply, /no room 999/); assert.match((await ask('what is overdue?')).reply, /overdue/); assert.match((await ask('arrivals today')).reply, /arrivals/);
  assert.equal((await ask('smoke in room 304')).tasks[0].priority, 'emergency'); assert.match((await ask('purple monkey')).reply, /You can ask/);
});

test('advisor: helps when it can, is ignored when it cannot', async (t) => {
  const calls = []; let answer;
  const plan = (p) => new Response(JSON.stringify({ plan: { source: 'model', priority: 'normal', emergency: false, tool_calls: [], ...p } }), { status: 200 });
  const a = await boot({ PYTHON_ADVISOR_URL: 'http://advisor.test:9000', PYTHON_ADVISOR_TOKEN: 'secret-token', PYTHON_ADVISOR_TIMEOUT_MS: '300' }, { fetch: (url, o) => { calls.push({ url, ...o, body: o.body && JSON.parse(o.body) }); return answer(o); } }, { demoHistoryDays: 12 });
  const g = a.client((await a.as('guest')).token); const send = async (text) => (await g.post('/guest/messages', { text })).data;
  a.ctx.db.run("DELETE FROM tasks WHERE room_id = 'rm_l506'"); a.ctx.db.run("DELETE FROM messages WHERE stay_id = 'sty_demo_james'");
  await t.test('fills in what the rules cannot read, in the right language', async () => {
    answer = () => plan({ tool_calls: [{ tool: 'assignTask', args: { department: 'concierge', title: 'Find a quiet reading spot', taskType: 'concierge: x', priority: 'urgent' } }], guest_reply: { message: 'We will find you a quiet corner.', locale: 'en' } });
    const r = await send('My book and I are after somewhere peaceful this afternoon'); assert.equal(r.task.title, 'Find a quiet reading spot'); assert.equal(r.task.priority, 'high'); assert.equal(r.messages[1].text, 'We will find you a quiet corner.');
    const { url, headers, body } = calls.at(-1); assert.equal(url, 'http://advisor.test:9000/v1/events'); assert.equal(headers.Authorization, 'Bearer secret-token'); assert.equal(body.stay.quiet_hours_start, '22:00'); assert.equal(body.stay.quiet_hours_end, '07:00');
    assert.doesNotMatch(JSON.stringify(body), /Harrington|example\.com|7700/, 'no surname, email or phone leaves');
    await send('Il bagno è sporco, può venire qualcuno per favore?'); assert.equal(calls.at(-1).body.stay.guest.language, 'it');
  });
  await t.test('an English reply to an Italian message is replaced', async () => {
    answer = () => plan({ guest_reply: { message: 'We will clean it.', locale: 'en' } }); assert.match((await send('La doccia non funziona, può venire qualcuno per favore?')).messages[1].text, /Ricevuto/);
  });
  await t.test('needs_human_triage goes to a person, not onto the task board', async () => {
    const before = a.ctx.db.get('SELECT COUNT(*) AS n FROM tasks').n;
    answer = () => plan({ needs_human_triage: true, tool_calls: [{ tool: 'assignTask', args: { department: 'front_desk', title: 'Read this message' } }], guest_reply: { message: 'ok', locale: 'en' } });
    const r = await send('hmm the thing from before, you know'); assert.equal(r.task, undefined); assert.equal(a.ctx.db.get('SELECT COUNT(*) AS n FROM tasks').n, before); assert.match(r.messages[1].text, /front desk/);
  });
  await t.test('a question stays a question when the advisor only has rules too', async () => {
    answer = () => plan({ source: 'rules', tool_calls: [{ tool: 'assignTask', args: { department: 'food_beverage', title: 'Food request', priority: 'high' } }] });
    assert.equal((await send('What time is breakfast?')).task, undefined); assert.equal((await send('The kettle is broken')).task.priority, 'normal');
  });
  await t.test('errors, nonsense and silence fall back to the rules', async () => {
    for (const reply of [() => { throw new Error('refused'); }, () => new Response('no', { status: 500 }), () => new Response('[]'), (o) => new Promise((_, no) => { o.signal.addEventListener('abort', () => no(o.signal.reason)); })]) { answer = reply; assert.equal((await send('Please could I have an iron')).task.department, 'housekeeping'); }
  });
  await t.test('emergencies and thanks never wait for it', async () => { const n = calls.length; answer = () => new Promise(() => {}); assert.equal((await send('There is a fire in my room')).task.priority, 'emergency'); await send('thanks!'); assert.equal(calls.length, n); });
  await t.test('erasing a guest erases them there too, and a failure does not matter', async () => {
    const admin = a.client((await a.as('admin')).token); const gone = departedGuests(a.ctx);
    answer = () => new Response(null, { status: 204 }); assert.equal((await admin.del(`/guests/${gone[0]}/personal-data`)).status, 204); await sleep(20);
    const c = calls.at(-1); assert.equal(c.method, 'DELETE'); assert.equal(c.url, `http://advisor.test:9000/v1/guests/${gone[0]}?confirm=true`);
    answer = () => { throw new Error('down'); }; assert.equal((await admin.del(`/guests/${gone[1]}/personal-data`)).status, 204); assert.equal((await admin.get(`/guests/${gone[1]}`)).data.name, 'Former guest');
  });
  await a.close();
  assert.equal(readPlan(null), null); assert.deepEqual(readPlan({ tool_calls: [{ tool: 'adjustPricing', args: {} }, { tool: 'assignTask', args: { department: 'revenue', title: 'Upsell' } }] }).items, []);
});
