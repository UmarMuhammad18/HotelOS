'use strict';
/** Small background work: raise overdue tasks, prepare suggestions for arrivals, forget old noise. */
const { iso, localDate } = require('./lib/time');
const DAYS = (n) => iso(Date.now() - n * 86_400_000);

function startJobs(ctx) {
  const { db } = ctx;
  const safely = (name, fn) => () => { try { fn(); } catch (err) { ctx.logger.error(`Background job failed: ${name}`, err.stack); } };
  const lastArrivals = new Map();
  const minute = safely('minute', () => {
    ctx.tasks.sweepOverdue();
    for (const { id } of db.all('SELECT id FROM properties')) {
      const property = ctx.people.getProperty(id);
      const today = localDate(new Date(), property.timezone);
      if (lastArrivals.get(id) !== today) { lastArrivals.set(id, today); ctx.suggestions.refreshArrivals(property); }
    }
  });
  const hour = safely('hour', () => {
    db.run('DELETE FROM notifications WHERE created_at < ?', DAYS(60));
    db.run('DELETE FROM activity WHERE created_at < ?', DAYS(180));
    db.run('DELETE FROM stripe_events WHERE created_at < ?', DAYS(60));
    db.run("DELETE FROM push_tokens WHERE stay_id IN (SELECT id FROM stays WHERE status IN ('departed','cancelled') AND check_out < ?)", DAYS(3).slice(0, 10));
  });
  const timers = [setInterval(minute, 60_000), setInterval(hour, 3_600_000)];
  timers.forEach((t) => t.unref());
  return () => timers.forEach(clearInterval);
}
module.exports = { startJobs };
