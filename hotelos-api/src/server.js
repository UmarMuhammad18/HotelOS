'use strict';
const http = require('node:http');
const { loadConfig, loadEnvFile, ConfigError } = require('./config');
const { createContext } = require('./context');
const { createApp } = require('./app');
const { startJobs } = require('./jobs');

/** Builds the whole server without listening. Tests call this with their own config. */
function createServer(config, overrides) {
  const ctx = createContext(config, overrides);
  ctx.demo?.prepare();
  const server = http.createServer(createApp(ctx));
  server.requestTimeout = 60_000;
  server.headersTimeout = 20_000;
  server.keepAliveTimeout = 65_000; // longer than most load balancers, so they never reuse a closed socket
  ctx.hub.attach(server);
  const stopJobs = startJobs(ctx);
  async function close() {
    stopJobs();
    ctx.demo?.close();
    ctx.hub.close();
    ctx.limiter.close();
    await new Promise((done) => { server.close(done); server.closeIdleConnections(); setTimeout(() => server.closeAllConnections(), 5000).unref(); });
    ctx.db.close();
  }
  return { ctx, server, close };
}

function main() {
  let config;
  try { loadEnvFile(); config = loadConfig(); } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    process.stderr.write(`HotelOS cannot start. ${err.message}\n`);
    process.exit(1);
  }
  const { ctx, server, close } = createServer(config);
  server.on('error', (err) => { ctx.logger.error('Could not listen', err.message); process.exit(1); });
  server.listen(config.port, config.host, () => {
    ctx.logger.info(`HotelOS ${config.version} is listening on port ${config.port}`, `demo=${config.demoMode} payments=${ctx.payments.enabled} advisor=${ctx.advisor.enabled}`);
    if (!config.demoMode && !ctx.db.get('SELECT 1 FROM organisations WHERE demo = 0')) ctx.logger.warn('No organisation yet. Create one with: npm run create-org');
  });
  let closing = false;
  const stop = (signal) => {
    if (closing) return;
    closing = true;
    ctx.logger.info(`Stopping on ${signal}`);
    close().then(() => process.exit(0), () => process.exit(1));
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('unhandledRejection', (err) => ctx.logger.error('Unhandled rejection', err?.stack ?? err));
}
if (require.main === module) main();
module.exports = { createServer };
