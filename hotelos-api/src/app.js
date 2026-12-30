'use strict';
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const E = require('./lib/errors');
const { createLimiter, network } = require('./lib/rateLimit');
const { webApp, contentSecurityPolicy } = require('./web');

const MINUTE = 60_000;

function createApp(ctx) {
  const { config } = ctx;
  const app = express();
  const limiter = createLimiter(config.rateLimits);
  ctx.limiter = limiter;
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.set('query parser', 'simple');

  const https = config.publicWebUrl?.startsWith('https://') ?? false;
  const web = webApp(config);
  app.use(helmet({ contentSecurityPolicy: false, strictTransportSecurity: https ? { maxAge: 15_552_000 } : false, crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use((req, res, next) => { res.setHeader('Content-Security-Policy', contentSecurityPolicy(web.scriptHashes(), { https })); next(); });

  const api = express.Router();
  app.use('/api', cors({ origin: (origin, done) => done(null, !!origin && config.corsOrigins.includes(origin.replace(/\/+$/, ''))), maxAge: 600, allowedHeaders: ['Authorization', 'Content-Type', 'X-Api-Key', 'Idempotency-Key'], exposedHeaders: ['Retry-After'] }));
  app.use('/api', (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

  // Stripe signs the exact bytes, so this route sits before the JSON parser.
  api.post('/stripe/webhook', express.raw({ type: () => true, limit: '1mb' }), (req, res, next) => {
    try { res.json(ctx.payments.webhook(req.body, req.get('stripe-signature') ?? '')); } catch (err) { next(err); }
  });

  /** Signed-in traffic is limited per person, so a hotel behind one address is not punished for being busy. */
  api.use((req, res, next) => {
    try {
      const header = req.get('authorization') ?? '';
      if (header.startsWith('Bearer ')) {
        if (req.path.startsWith('/auth/') || req.path === '/health' || req.path === '/config' || req.path === '/leads') limiter.take(`ip:${network(req.ip)}`, 300, MINUTE);
        else {
          // Only bad tokens count, so a guest on the hotel wifi cannot shut out staff behind the same address.
          try { req.principal = ctx.people.authenticate(header.slice(7).trim()); } catch (err) { limiter.take(`badtoken:${network(req.ip)}`, 120, MINUTE); throw err; }
          limiter.take(req.principal.key, 900, MINUTE);
        }
      } else limiter.take(`ip:${network(req.ip)}`, 300, MINUTE);
      next();
    } catch (err) { next(err); }
  });
  const smallJson = express.json({ limit: '100kb' });
  const importJson = express.json({ limit: '2mb' });
  api.use((req, res, next) => (req.path === '/integrations/import' && req.principal ? importJson : smallJson)(req, res, next));

  api.use(require('./routes/public')(ctx));
  api.use('/v1', require('./routes/machine')(ctx));
  api.use((req, res, next) => next(req.principal ? undefined : E.unauthorised('Sign in to continue.')));
  api.use((req, res, next) => next(req.principal.user?.must_change_password && req.path !== '/me' && req.path !== '/me/password'
    ? E.forbidden('Choose your own password first. The one you were given is temporary.', 'password_change_required') : undefined));
  api.use(require('./routes/session')(ctx));
  api.use('/guest', require('./routes/guest')(ctx));
  api.use(require('./routes/staff')(ctx));
  api.use((req, res, next) => next(E.notFound('That page')));
  app.use('/api', api);

  app.use(web.handler);

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (res.headersSent) { res.destroy(); return; }
    let e = err;
    if (!(e instanceof E.ApiError)) {
      if (err.type === 'entity.too.large') e = new E.ApiError(413, 'too_large', 'That is too large to send. Shorten it and try again.');
      else if (err.type === 'entity.parse.failed' || err.type === 'encoding.unsupported' || err instanceof URIError || (err.status >= 400 && err.status < 500)) e = E.badRequest('The request could not be read. Check that it is valid JSON.');
      else {
        ctx.logger.error(`${req.method} ${req.path} failed`, err.stack);
        e = new E.ApiError(500, 'server_error', 'Something went wrong on our side. Try again in a moment.');
      }
    }
    if (err.retryAfter) res.setHeader('Retry-After', err.retryAfter);
    res.status(e.status).json({ error: { code: e.code, message: e.message } });
  });
  return app;
}
module.exports = { createApp };
