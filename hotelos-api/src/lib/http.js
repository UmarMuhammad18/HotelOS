'use strict';
const E = require('./errors');
/** Wraps a handler: the return value becomes the JSON body, and thrown errors reach the error handler. */
const handle = (status, fn) => async (req, res, next) => {
  try {
    const body = await fn(req, res);
    if (res.headersSent) return;
    if (status === 204) res.status(204).end(); else res.status(status).json(body);
  } catch (err) { next(err); }
};
const ok = (fn) => handle(200, fn);
const created = (fn) => handle(201, fn);
const empty = (fn) => handle(204, fn);
const allow = (...roles) => (req, res, next) => next(roles.includes(req.principal.role) ? undefined : E.forbidden('Your account does not have access to this. Ask an admin if you need it.'));
/** One query value, trimmed. Repeated parameters are refused. */
const param = (req, name, fallback) => {
  const v = req.query[name];
  if (v === undefined || v === '') return fallback;
  if (typeof v !== 'string' || v.length > 200) throw E.badRequest(`The ${name} filter is not valid.`);
  return v.trim();
};
const choice = (req, name, values, fallback) => {
  const v = param(req, name, fallback);
  if (v !== undefined && !values.includes(v)) throw E.badRequest(`${name} must be one of: ${values.join(', ')}.`);
  return v;
};
const number = (req, name, fallback, min, max) => {
  const v = param(req, name);
  if (v === undefined) return fallback;
  if (!/^\d+$/.test(v)) throw E.badRequest(`${name} must be a whole number.`);
  return Math.min(max, Math.max(min, Number(v)));
};
module.exports = { ok, created, empty, allow, param, choice, number };
