'use strict';
const { Router } = require('express');
const E = require('../lib/errors');
const { ok, created } = require('../lib/http');
const { read, str, email, int, oneOf } = require('../lib/validate');
const { network } = require('../lib/rateLimit');
const { newId } = require('../lib/ids');
const { iso } = require('../lib/time');

const QUARTER = 15 * 60_000;
const HOUR = 60 * 60_000;

module.exports = (ctx) => {
  const { config, db } = ctx;
  const r = Router();
  const startedAt = Date.now();
  r.get('/health', ok(() => { db.get('SELECT 1'); return { status: 'ok', version: config.version, uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000) }; }));
  r.get('/config', ok(() => ({ demoMode: config.demoMode, paymentsEnabled: ctx.payments.enabled, aiProvider: ctx.advisor.enabled ? 'advisor' : 'rules' })));

  /**
   * Every attempt is counted before the answer is known, so guesses sent at the same moment cannot slip through, and taken back when it
   * is right. The tight limit is per person and address: a stranger who knows an email cannot lock its owner out.
   */
  async function guarded(req, account, attempt, message) {
    const from = network(req.ip);
    const ip = `login:ip:${from}`; const who = `login:who:${account}:${from}`; const all = `login:all:${account}`;
    const wait = 'Too many attempts. Wait 15 minutes and try again.';
    ctx.limiter.check(ip, 40, QUARTER, wait);
    ctx.limiter.check(who, 10, QUARTER, wait);
    ctx.limiter.check(all, 200, QUARTER, wait);
    for (const key of [ip, who, all]) ctx.limiter.fail(key, QUARTER);
    const result = await attempt();
    if (!result) throw E.unauthorised(message, 'wrong_details');
    ctx.limiter.clear(who); ctx.limiter.refund(ip); ctx.limiter.refund(all);
    return result;
  }
  r.post('/auth/login', ok(async (req) => {
    const b = read(req.body, { email: str('your email address', { max: 254 }), password: str('your password', { max: 200 }) }, ['email', 'password']);
    const user = await guarded(req, b.email.toLowerCase(), () => ctx.people.login(b.email, req.body.password), 'That email and password do not match. Check both and try again.');
    db.run('UPDATE users SET last_seen_at = ? WHERE id = ?', iso(), user.id);
    return ctx.people.staffSession(user);
  }));
  r.post('/auth/guest', ok(async (req) => {
    const b = read(req.body, { bookingRef: str('your booking reference', { max: 40 }), lastName: str('your last name', { max: 80 }) }, ['bookingRef', 'lastName']);
    const stay = await guarded(req, `guest:${b.bookingRef.toLowerCase()}`, async () => ctx.people.findStay(b.bookingRef, b.lastName), 'We could not find that booking. Check the reference and last name on your confirmation.');
    return ctx.people.guestSession(stay);
  }));
  r.post('/auth/demo', ok((req) => {
    if (!ctx.demo) throw E.notFound('That page');
    const { as } = read(req.body, { as: oneOf('role', ['admin', 'manager', 'staff', 'guest']) }, ['as']);
    return ctx.demo.session(as);
  }));

  r.post('/leads', created((req) => {
    // Bots fill in every field. People never see this one.
    if (typeof req.body?.website === 'string' && req.body.website.trim()) return { id: newId('led') };
    ctx.limiter.take(`leads:${network(req.ip)}`, 5, HOUR, 'You have already sent a few requests. We will be in touch, or try again in an hour.');
    const b = read(req.body, {
      name: str('your name', { max: 120 }), email: email('your email address'), company: str('your hotel or company', { max: 160 }),
      rooms: int('number of rooms', { min: 1, max: 1_000_000, nullable: true }), message: str('your message', { max: 3000, nullable: true }),
    }, ['name', 'email', 'company']);
    const lead = { id: newId('led'), name: b.name, email: b.email, company: b.company, rooms: b.rooms ?? null, message: b.message ?? null, created_at: iso() };
    db.insert('leads', lead);
    if (config.leadsWebhookUrl) {
      const { created_at: createdAt, ...rest } = lead;
      ctx.fetch(config.leadsWebhookUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'lead.created', lead: { ...rest, createdAt } }), signal: AbortSignal.timeout(5000), redirect: 'error' })
        .then((res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); })
        .catch((err) => ctx.logger.warn('Lead saved, but the webhook did not accept it', err.message));
    }
    return { id: lead.id };
  }));
  return r;
};
