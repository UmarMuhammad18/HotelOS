'use strict';
/** Machine access with X-Api-Key. Each key reaches one hotel. */
const { Router } = require('express');
const E = require('../lib/errors');
const { ok, created } = require('../lib/http');
const { read, str, oneOf, bool, int, date, email } = require('../lib/validate');
const { network } = require('../lib/rateLimit');
const { sha256 } = require('../lib/ids');
const { HOUSEKEEPING, ROOM_TYPES, LANGUAGES } = require('../lib/enums');

module.exports = (ctx) => {
  const r = Router();
  r.use((req, res, next) => {
    try {
      const secret = req.get('x-api-key');
      try { if (!secret) throw E.unauthorised('Send your API key in the X-Api-Key header.', 'invalid_key'); req.machine = ctx.integrations.authenticateKey(secret); } catch (err) { ctx.limiter.take(`badkey:${network(req.ip)}`, 30, 60_000); throw err; }
      ctx.limiter.take(req.machine.key, 1200, 60_000);
      next();
    } catch (err) { next(err); }
  });
  r.put('/reservations/:externalRef', ok((req, res) => {
    const { property, actor } = req.machine;
    const bookingRef = str('a reservation reference', { max: 40 })(req.params.externalRef);
    const b = read(req.body, {
      firstName: str('a first name', { max: 80 }), lastName: str('a last name', { max: 80 }), email: email('an email address', { nullable: true }), phone: str('a phone number', { max: 40, nullable: true }),
      language: oneOf('language', LANGUAGES), vip: bool('vip'), notes: str('notes', { max: 2000, min: 0 }), checkIn: date('checkIn'), checkOut: date('checkOut'), roomNumber: str('a room number', { max: 12, nullable: true }),
      roomType: oneOf('room type', ROOM_TYPES), adults: int('adults', { min: 1, max: 20 }), rateMinor: int('rateMinor', { min: 0, max: 100_000_000 }), source: str('a source', { max: 60 }), status: oneOf('status', ['booked', 'in_house', 'departed', 'cancelled']),
    });
    const result = ctx.stays.upsert(property, { bookingRef, ...b });
    ctx.log.audit(actor, result.created ? 'reservation.created' : 'reservation.updated', bookingRef, null, property.id);
    res.status(result.created ? 201 : 200);
    res.json(result.stay);
  }));
  r.patch('/rooms/:number', ok((req) => {
    const { property, actor } = req.machine;
    const room = ctx.rooms.byNumber(property.id, req.params.number);
    if (!room) throw E.notFound('That room');
    return ctx.rooms.update(property, room.id, read(req.body, { housekeeping: oneOf('housekeeping', HOUSEKEEPING), outOfOrder: bool('outOfOrder'), doNotDisturb: bool('doNotDisturb'), note: str('a note', { max: 500, nullable: true }) }), actor);
  }));
  r.post('/events', created((req, res) => {
    const { property, actor } = req.machine;
    const b = read(req.body, { roomNumber: str('a room number', { max: 12, nullable: true }), text: str('the event text', { max: 2000 }), source: str('a source', { max: 60 }) }, ['text', 'source']);
    const given = req.get('idempotency-key');
    if (given && given.length > 200) throw E.badRequest('The Idempotency-Key header can be up to 200 characters.');
    // Without a key, the same event sent again within five minutes counts as a retry.
    const slot = Math.floor(Date.now() / 300_000);
    const digest = sha256(JSON.stringify([b.roomNumber ?? '', b.text, b.source]));
    const run = () => ({ task: ctx.router.inbound(property, b, actor) });
    const previous = given ? null : ctx.db.get('SELECT 1 FROM inbound_events WHERE property_id = ? AND key = ?', property.id, `auto:${slot - 1}:${digest}`);
    const { repeated, body } = ctx.integrations.once(property, given ? `key:${req.machine.key}:${given}` : `auto:${previous ? slot - 1 : slot}:${digest}`, run);
    if (repeated || !body.task) res.status(200).json(body);
    return body;
  }));
  r.use((req, res, next) => next(E.notFound('That page')));
  return r;
};
