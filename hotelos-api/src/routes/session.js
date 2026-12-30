'use strict';
const { Router } = require('express');
const E = require('../lib/errors');
const P = require('../core/present');
const { ok, empty } = require('../lib/http');
const { read, str, oneOf } = require('../lib/validate');

module.exports = (ctx) => {
  const r = Router();
  r.get('/me', ok(({ principal: p }) => (p.kind === 'guest'
    ? { user: ctx.people.presentGuest(p.guest), properties: [p.property], stay: P.stay(p.stay) }
    : { user: ctx.people.present(p.user), properties: ctx.people.propertiesFor(p.user) })));
  r.post('/me/password', empty(async (req) => {
    if (req.principal.kind !== 'staff') throw E.forbidden('Guests sign in with a booking reference, so there is no password to change.');
    ctx.limiter.take(`password:${req.principal.key}`, 10, 15 * 60_000, 'Too many attempts. Wait 15 minutes and try again.');
    const { currentPassword, newPassword } = req.body ?? {};
    if (typeof currentPassword !== 'string' || !currentPassword) throw E.invalid('Enter your current password.');
    await ctx.people.changePassword(req.principal, currentPassword.slice(0, 200), newPassword);
  }));
  const token = (v) => { const t = str('a push token', { max: 200 })(v); if (t !== undefined && !ctx.notify.EXPO_TOKEN.test(t)) throw E.invalid('That push token is not valid.'); return t; };
  r.post('/me/push-token', empty((req) => {
    const b = read(req.body, { token, platform: oneOf('platform', ['ios', 'android', 'web']) }, ['token', 'platform']);
    ctx.notify.saveToken(req.principal, b.token, b.platform);
  }));
  r.delete('/me/push-token', empty((req) => ctx.notify.removeToken(req.principal, read(req.body, { token }, ['token']).token)));
  return r;
};
