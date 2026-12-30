'use strict';
const { Router } = require('express');
const E = require('../lib/errors');
const P = require('../core/present');
const { ok, created, allow } = require('../lib/http');
const { read, str, oneOf, bool, int, stringMap } = require('../lib/validate');
const { REQUEST_KINDS, LANGUAGES, ACTIVE } = require('../lib/enums');

module.exports = (ctx) => {
  const { db } = ctx;
  const r = Router();
  r.use(allow('guest'));
  /** Guests can write a lot in a hurry, but not enough to flood a front desk. */
  const pace = (req) => ctx.limiter.take(`guestwrite:${req.principal.key}`, 20, 60_000, 'That is a lot of messages at once. Wait a minute, or call the front desk.');

  function home(p) {
    const stay = ctx.stays.row(p.stay.id);
    const g = db.get('SELECT * FROM guests WHERE id = ?', p.guest.id);
    return {
      stay: P.stay(stay), guest: { id: g.id, name: `${g.first_name} ${g.last_name}`, firstName: g.first_name, language: g.language, preferences: JSON.parse(g.preferences) },
      property: p.property, doNotDisturb: stay.status === 'in_house' && !!stay.room_id && !!db.get('SELECT do_not_disturb FROM rooms WHERE id = ?', stay.room_id).do_not_disturb,
      activeRequests: db.get(`SELECT COUNT(*) AS n FROM tasks WHERE stay_id = ? AND guest_title IS NOT NULL AND status IN ${ACTIVE}`, stay.id).n, unreadMessages: ctx.inbox.guestUnread(stay.id),
    };
  }
  r.get('/stay', ok((req) => home(req.principal)));
  r.get('/requests', ok((req) => ctx.tasks.forStay(req.principal.stay.id)));
  r.post('/requests', created((req) => {
    pace(req);
    const b = read(req.body, { kind: oneOf('request', REQUEST_KINDS), details: str('details', { max: 1000, min: 0 }), preferredTime: str('a preferred time', { max: 60, min: 0 }) }, ['kind']);
    return ctx.router.guestRequest(req.principal, b);
  }));
  r.get('/messages', ok((req) => ctx.inbox.guestOpen(req.principal.stay.id)));
  r.post('/messages', created((req) => {
    pace(req);
    return ctx.router.guestMessage(req.principal, read(req.body, { text: str('a message', { max: 2000 }) }, ['text']).text);
  }));
  r.get('/folio', ok((req) => ctx.stays.folio(req.principal.stay.id, req.principal.property.currency)));
  r.post('/folio/pay', ok((req) => { pace(req); return ctx.payments.pay(req.principal); }));
  r.get('/offers', ok((req) => {
    const { stay, property } = req.principal;
    if (stay.status === 'in_house') db.tx(() => ctx.stays.ensureOffers(property, stay));
    return ctx.stays.offers(stay.id);
  }));
  r.post('/offers/:id/accept', ok((req) => ctx.stays.acceptOffer(req.principal.property, req.principal.stay, req.params.id, req.principal.actor)));
  r.patch('/preferences', ok((req) => {
    const { stay, guest, property, actor } = req.principal;
    const b = read(req.body, { preferences: stringMap('preferences'), doNotDisturb: bool('do not disturb'), language: oneOf('language', LANGUAGES) });
    db.tx(() => {
      if (b.doNotDisturb !== undefined) {
        if (stay.status !== 'in_house' || !stay.room_id) throw E.conflict('not_in_house', 'You can turn this on once you have checked in.');
        ctx.rooms.update(property, stay.room_id, { doNotDisturb: b.doNotDisturb }, actor);
      }
      if (b.preferences || b.language) ctx.guests.update(property, guest.id, { ...(b.preferences ? { preferences: b.preferences } : {}), ...(b.language ? { language: b.language } : {}) }, actor);
    });
    return home(req.principal);
  }));
  r.post('/checkout', ok(async (req) => {
    pace(req);
    const { property, stay, actor } = req.principal;
    const done = await ctx.payments.checkOut(property, stay.id, actor);
    return { stay: done, folio: ctx.stays.folio(stay.id, property.currency) };
  }));
  r.post('/review', created((req) => {
    pace(req);
    return ctx.reviews.create(req.principal, read(req.body, { rating: int('rating', { min: 1, max: 5 }), comment: str('a comment', { max: 3000 }) }, ['rating', 'comment']));
  }));
  return r;
};
