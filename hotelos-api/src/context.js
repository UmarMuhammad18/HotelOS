'use strict';
/** Wires the services together. Each service receives ctx and finds the others on it at call time. */
const { openDatabase } = require('./db');

function createLogger(quiet) {
  const write = (level) => (message, detail) => {
    if (quiet && level !== 'error') return;
    const line = JSON.stringify({ time: new Date().toISOString(), level, message, ...(detail !== undefined ? { detail: String(detail).slice(0, 2000) } : {}) });
    (level === 'error' ? process.stderr : process.stdout).write(`${line}\n`);
  };
  return { info: write('info'), warn: write('warn'), error: write('error') };
}

/** overrides: { fetch, stripe, logger } are swapped in tests. */
function createContext(config, overrides = {}) {
  const ctx = { config, db: openDatabase(config.databaseFile), logger: overrides.logger ?? createLogger(config.isTest), fetch: overrides.fetch ?? ((...a) => fetch(...a)), stripe: overrides.stripe };
  ctx.hub = require('./core/hub')(ctx);
  ctx.log = require('./core/log')(ctx);
  ctx.people = require('./core/people')(ctx);
  ctx.notify = require('./core/notify')(ctx);
  ctx.rooms = require('./core/rooms')(ctx);
  ctx.stays = require('./core/stays')(ctx);
  ctx.guests = require('./core/guests')(ctx);
  ctx.tasks = require('./core/tasks')(ctx);
  ctx.inbox = require('./core/inbox')(ctx);
  ctx.suggestions = require('./core/suggestions')(ctx);
  ctx.overview = require('./core/overview')(ctx);
  ctx.revenue = require('./core/revenue')(ctx);
  ctx.reviews = require('./core/reviews')(ctx);
  ctx.handovers = require('./core/handovers')(ctx);
  ctx.payments = require('./core/payments')(ctx);
  ctx.integrations = require('./core/integrations')(ctx);
  ctx.advisor = require('./ai/advisor')(ctx);
  ctx.router = require('./ai/router')(ctx);
  ctx.assistant = require('./ai/assistant')(ctx);
  ctx.demo = config.demoMode ? require('./demo')(ctx) : null;
  return ctx;
}
module.exports = { createContext, createLogger };
