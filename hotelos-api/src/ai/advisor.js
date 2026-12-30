'use strict';
/**
 * Optional second opinion from hotel_ai (POST /v1/events). It can sharpen the department, priority and reply.
 * It is never needed: any failure returns null and the rules decide.
 */
const { newId } = require('../lib/ids');

const PREFIX = {
  front_desk: 'front_desk', reservations: 'front_desk', accessibility: 'front_desk', accessibility_assistance: 'front_desk', guest_relations: 'guest_relations',
  security: 'security', spa: 'spa', laundry: 'housekeeping', valet: 'front_desk', room_service: 'food_beverage', food_beverage: 'food_beverage', concierge: 'concierge', maintenance: 'maintenance', housekeeping: 'housekeeping',
};
const PRIORITY = { low: 'low', normal: 'normal', medium: 'normal', high: 'high', urgent: 'high', emergency: 'emergency' };
const tidy = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const sentence = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Keeps only what we recognise. Anything else in the plan is ignored. */
function readPlan(plan) {
  if (!plan || typeof plan !== 'object') return null;
  const items = [];
  for (const call of Array.isArray(plan.tool_calls) ? plan.tool_calls.slice(0, 6) : []) {
    let department; let title;
    const args = call?.args ?? {};
    if (call?.tool === 'createMaintenanceTicket') { department = 'maintenance'; title = args.issueDescription; }
    if (call?.tool === 'assignTask') {
      const [, prefix, rest] = String(args.taskType ?? '').match(/^([a-z_]+):\s*(.*)$/s) ?? [null, null, args.taskType];
      if ((prefix && !PREFIX[prefix]) || args.department === 'revenue') continue; // revenue ideas are not guest requests
      department = prefix ? PREFIX[prefix] : 'housekeeping';
      title = rest;
    }
    department = PREFIX[args.department] ?? department;
    title = args.title ?? title;
    if (!department || !tidy(title, 120) || items.some((i) => i.department === department)) continue;
    items.push({ department, title: sentence(tidy(title, 120)), priority: PRIORITY[args.priority] ?? PRIORITY[plan.priority] ?? 'normal' });
  }
  const reply = tidy(plan.guest_reply?.message, 600);
  const triage = plan.needs_human_triage === true;
  // "Nobody could tell what the guest wants" means a person reads the message. It does not become a task.
  return { emergency: plan.emergency === true, model: plan.source === 'model', triage, items: triage && plan.emergency !== true ? [] : items.slice(0, 3), reply: reply || null, locale: tidy(plan.guest_reply?.locale, 8).slice(0, 2).toLowerCase() || null };
}

const baseOf = (config) => (/\/v1$/.test(config.advisorUrl) ? config.advisorUrl : `${config.advisorUrl}/v1`);
const ERASE_RETRIES = [0, 2000, 15_000];

module.exports = (ctx) => ({
  enabled: !!ctx.config.advisorUrl,
  async ask({ stay, guest, property, text, language }) {
    const { config } = ctx;
    if (!config.advisorUrl) return null;
    const id = newId('evt');
    try {
      const res = await ctx.fetch(`${baseOf(config)}/events`, {
        method: 'POST', signal: AbortSignal.timeout(config.advisorTimeoutMs),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.advisorToken}`, 'Idempotency-Key': id, 'X-Advisor-Budget-Ms': String(Math.min(30_000, Math.max(200, config.advisorTimeoutMs - 300))) },
        body: JSON.stringify({
          event: { id, channel: 'guest_chat', reservation_id: stay.id, room_number: stay.room_number ?? '', guest_id: guest.id, text, metadata: {}, trace_id: id },
          // First name only. No email, phone or notes leave the API.
          stay: {
            guest: { guest_id: guest.id, full_name: guest.first_name, vip: !!guest.vip, language, preferences: JSON.parse(guest.preferences), past_requests: [] },
            room_number: stay.room_number ?? '', check_in: stay.check_in, check_out: stay.check_out, reservation_id: stay.id, is_returning_guest: false, hotel_timezone: property.timezone,
            quiet_hours_start: property.quietHoursStart, quiet_hours_end: property.quietHoursEnd,
          },
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return readPlan((await res.json())?.plan);
    } catch (err) {
      ctx.logger.warn('Advisor did not answer, using the built-in rules', err.message);
      return null;
    }
  },
  /** Tells the advisor to forget a guest. Runs in the background: the erasure here has already happened. */
  async forget(guestId, waits = ERASE_RETRIES) {
    const { config } = ctx;
    if (!config.advisorUrl) return true;
    let reason = '';
    for (const wait of waits) {
      if (wait) await new Promise((done) => { setTimeout(done, wait).unref(); });
      try {
        const res = await ctx.fetch(`${baseOf(config)}/guests/${encodeURIComponent(guestId)}?confirm=true`, { method: 'DELETE', signal: AbortSignal.timeout(5000), headers: { Authorization: `Bearer ${config.advisorToken}` } });
        if (res.ok || res.status === 404) return true;
        reason = `HTTP ${res.status}`;
      } catch (err) { reason = err.message; }
    }
    ctx.logger.error(`The advisor did not confirm erasing guest ${guestId}. Delete it there by hand.`, reason);
    return false;
  },
});
module.exports.readPlan = readPlan;
