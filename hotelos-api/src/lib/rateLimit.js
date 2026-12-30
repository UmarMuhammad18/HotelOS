'use strict';
const { tooMany } = require('./errors');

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
    clear: (key) => hits.delete(key),
    close: () => clearInterval(sweep),
  };
}
module.exports = { createLimiter };
