'use strict';
const { seed, wipe, ORG, TZ } = require('./seed');
const { localDate, localHour } = require('../lib/time');

module.exports = (ctx) => {
  const { db, config } = ctx;
  const simulation = require('./simulation')(ctx);
  let timer = null;
  let daily = null;

  const seededOn = () => { const r = db.get("SELECT value FROM settings WHERE key = 'demo_seeded_at'"); return r ? localDate(r.value, TZ) : null; };
  const today = () => localDate(new Date(), TZ);
  function reset() {
    const started = Date.now();
    db.tx(() => { wipe(ctx); seed(ctx); });
    ctx.hub.restart();
    ctx.logger.info('Demo data is ready', `${Date.now() - started} ms`);
  }
  const next = () => {
    timer = setTimeout(() => {
      try { simulation.tick(); } catch (err) { ctx.logger.warn('The demo skipped an event', err.message); }
      next();
    }, 20_000 + Math.random() * 40_000);
    timer.unref();
  };
  const api = {
    reset, tick: simulation.tick,
    running: () => timer !== null,
    start() { if (!timer) next(); },
    stop() { clearTimeout(timer); timer = null; },
    refreshing: () => daily !== null,
    close() { api.stop(); clearInterval(daily); daily = null; },
    /** Dates in the demo are relative to the day it was made, so it is made again each morning. */
    prepare() {
      if (!db.get('SELECT 1 FROM organisations WHERE id = ?', ORG) || seededOn() !== today()) reset();
      if (config.simulation) api.start();
      daily = setInterval(() => { try { if (seededOn() !== today() && localHour(new Date(), TZ) >= 4) reset(); } catch (err) { ctx.logger.error('Could not refresh the demo', err.stack); } }, 10 * 60_000);
      daily.unref();
    },
    session(as) {
      if (as === 'guest') return ctx.people.guestSession(ctx.people.findStay('BK-1000', 'Harrington'));
      const user = db.get('SELECT * FROM users WHERE id = ?', `usr_demo_${as}`);
      db.run('UPDATE users SET last_seen_at = ? WHERE id = ?', new Date().toISOString(), user.id);
      return ctx.people.staffSession(user);
    },
  };
  return api;
};
