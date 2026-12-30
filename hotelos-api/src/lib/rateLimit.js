'use strict';
const { tooMany } = require('./errors');

/** One IPv6 customer holds a whole /64, so those addresses count as one. */
function network(ip = '') {
  const v4 = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (v4) return v4[1];
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.split('%')[0].split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const full = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return full.slice(0, 4).map((g) => g.toLowerCase().replace(/^0+(?=.)/, '')).join(':');
}

/** Fixed-window counters in memory. One API process per database, so that is enough. */
function createLimiter(enabled = true) {
  const hits = new Map();
  const sweep = setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.until <= now) hits.delete(k); }, 60_000);
  sweep.unref();
  const entry = (key, windowMs) => {
    let e = hits.get(key);
    if (!e || e.until <= Date.now()) { e = { n: 0, until: Date.now() + windowMs }; hits.set(key, e); }
    return e;
  };
  const wait = (e) => Math.max(1, Math.ceil((e.until - Date.now()) / 1000));
  return {
    /** Counts one hit and throws 429 once the limit is passed. */
    take(key, max, windowMs, message) {
      if (!enabled) return;
      const e = entry(key, windowMs);
      e.n += 1;
      if (e.n > max) throw Object.assign(tooMany(message), { retryAfter: wait(e) });
    },
    /** Throws if the limit is already used up, without counting. Pair with fail(). */
    check(key, max, windowMs, message) {
      if (!enabled) return;
      const e = hits.get(key);
      if (e && e.until > Date.now() && e.n >= max) throw Object.assign(tooMany(message), { retryAfter: wait(e) });
    },
    fail(key, windowMs) { if (enabled) entry(key, windowMs).n += 1; },
    /** Takes back one hit counted with fail(). */
    refund(key) { const e = hits.get(key); if (e && e.n > 0) e.n -= 1; },
    clear: (key) => hits.delete(key),
    close: () => clearInterval(sweep),
  };
}
module.exports = { createLimiter, network };
