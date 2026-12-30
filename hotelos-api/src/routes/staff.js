'use strict';
const { Router } = require('express');
const E = require('../lib/errors');
const { ok, created, empty, allow, param, choice, number } = require('../lib/http');
const V = require('../lib/validate');
const { DEPARTMENTS, PRIORITIES, STATUSES, HOUSEKEEPING } = require('../lib/enums');

const { read, str, oneOf, bool, int, dateTime, idList, stringMap } = V;

module.exports = (ctx) => {
  const { db } = ctx;
  const r = Router();
  r.use(allow('staff', 'manager', 'admin'));
  /** Resolves ?propertyId= against what this person may see. */
  r.use((req, res, next) => {
    try {
      const wanted = param(req, 'propertyId');
      let property;
      const mine = ctx.people.propertiesFor(req.principal.user);
      property = wanted ? mine.find((p) => p.id === wanted) : mine[0];
      if (!property) throw E.forbidden(wanted ? 'You do not have access to that hotel.' : 'You have not been given a hotel yet. Ask an admin to add you to one.', 'no_property_access');
      req.property = property;
      req.properties = mine;
      req.actor = req.principal.actor;
      next();
    } catch (err) { next(err); }
  });
  const manager = allow('manager', 'admin');
  const admin = allow('admin');
  const text = (label, max = 2000) => (req) => read(req.body, { text: str(label, { max }) }, ['text']).text;

  r.get('/overview', ok((req) => ctx.overview.get(req.property)));

  r.get('/rooms', ok((req) => ctx.rooms.list(req.property)));
  r.get('/rooms/:id', ok((req) => ({ ...ctx.rooms.get(req.property, req.params.id), tasks: ctx.tasks.forRoom(req.params.id) })));
  r.patch('/rooms/:id', ok((req) => ctx.rooms.update(req.property, req.params.id, read(req.body, {
    housekeeping: oneOf('housekeeping', HOUSEKEEPING), outOfOrder: bool('out of order'), doNotDisturb: bool('do not disturb'), note: str('a note', { max: 500, nullable: true }),
  }), req.actor)));

  r.get('/tasks', ok((req) => ctx.tasks.list(req.property, {
    status: choice(req, 'status', ['active', 'done', 'all'], 'active'), department: choice(req, 'department', DEPARTMENTS), assignee: param(req, 'assignee'), roomId: param(req, 'roomId'), q: param(req, 'q'),
  }, req.principal.user)));
  const taskFields = { title: str('a title', { max: 160 }), description: str('a description', { max: 4000, min: 0 }), department: oneOf('department', DEPARTMENTS), priority: oneOf('priority', PRIORITIES), dueAt: dateTime('due time') };
  const id = (label) => str(label, { max: 64, nullable: true });
  r.post('/tasks', created((req) => {
    const b = read(req.body, { ...taskFields, roomId: id('a room'), guestId: id('a guest'), assigneeId: id('a person') }, ['title', 'department']);
    const read1 = ctx.router.classify(`${b.title} ${b.description ?? ''}`, { staff: true });
    const issue = read1.items.find((i) => i.department === b.department && i.priority !== 'emergency')?.issue ?? 'other';
    return ctx.tasks.create(req.property, { ...b, issue, source: 'staff' }, req.actor);
  }));
  r.get('/tasks/:id', ok((req) => ctx.tasks.get(req.property, req.params.id)));
  r.patch('/tasks/:id', ok((req) => ctx.tasks.update(req.property, req.params.id, read(req.body, { ...taskFields, status: oneOf('status', STATUSES), assigneeId: id('a person') }), req.actor)));
  r.post('/tasks/:id/notes', created((req) => ctx.tasks.addNote(req.property, req.params.id, text('a note')(req), req.actor)));

  r.get('/staff', ok((req) => ctx.people.staffAt(req.property)));

  r.get('/guests', ok((req) => ctx.guests.list(req.property, { status: choice(req, 'status', ['in_house', 'arriving', 'departed', 'all'], 'in_house'), q: param(req, 'q', '') })));
  r.get('/guests/:id', ok((req) => ctx.guests.get(req.property, req.params.id)));
  r.patch('/guests/:id', ok((req) => ctx.guests.update(req.property, req.params.id, read(req.body, {
    vip: bool('vip'), preferences: stringMap('preferences'), notes: str('notes', { max: 4000, min: 0 }), accessibility: str('access needs', { max: 1000, nullable: true }),
  }), req.actor)));
  r.get('/guests/:id/export', admin, ok((req) => ctx.guests.exportData(req.property, req.params.id, req.actor)));
  r.delete('/guests/:id/personal-data', admin, empty((req) => ctx.guests.anonymise(req.property, req.params.id, req.actor)));

  r.post('/stays/:id/check-in', ok((req) => ctx.stays.checkIn(req.property, req.params.id, read(req.body, { roomId: str('a room', { max: 64 }) }, ['roomId']).roomId, req.actor)));
  // Bills belong to the front desk, managers and admins; other teams can check a settled guest out.
  const handlesBills = (req) => req.principal.user.role !== 'staff' || req.principal.user.department === 'front_desk';
  r.post('/stays/:id/check-out', ok((req) => {
    const { force } = read(req.body, { force: bool('force') });
    if (force && !handlesBills(req)) throw E.forbidden('Only the front desk and managers can check out a guest who still owes money.');
    return ctx.payments.checkOut(req.property, req.params.id, req.actor, { force });
  }));

  r.get('/stays/:id/folio', ok((req) => {
    if (!handlesBills(req)) throw E.forbidden('Only the front desk and managers can see a guest\'s bill.');
    ctx.stays.find(req.property, req.params.id); return ctx.stays.folio(req.params.id, req.property.currency); }));
  r.post('/stays/:id/payments', created((req) => {
    if (!handlesBills(req)) throw E.forbidden('Only the front desk and managers can record payments.');
    return ctx.payments.record(req.property, req.params.id, read(req.body, { amountMinor: int('the amount', { min: 1, max: 100_000_000 }), method: oneOf('method', ['card', 'cash', 'transfer']), reference: str('a reference', { max: 60, nullable: true }) }, ['amountMinor', 'method']), req.actor);
  }));

  r.get('/inbox', ok((req) => ctx.inbox.list(req.property)));
  r.get('/inbox/:stayId', ok((req) => ctx.inbox.open(req.property, req.params.stayId)));
  r.post('/inbox/:stayId', created((req) => ctx.inbox.reply(req.property, req.params.stayId, text('a message')(req), req.actor)));

  r.get('/suggestions', ok((req) => ctx.suggestions.list(req.property, choice(req, 'status', ['pending', 'accepted', 'dismissed', 'all'], 'pending'))));
  r.post('/suggestions/:id/accept', ok((req) => ctx.suggestions.accept(req.property, req.params.id, req.actor)));
  r.post('/suggestions/:id/dismiss', ok((req) => ctx.suggestions.dismiss(req.property, req.params.id)));

  r.get('/handover', ok((req) => ctx.handovers.list(req.property)));
  r.post('/handover', created((req) => ctx.handovers.create(req.property, read(req.body, { note: str('a note', { max: 2000, nullable: true }) }).note, req.actor)));
  r.post('/handover/:id/acknowledge', ok((req) => ctx.handovers.acknowledge(req.property, req.params.id, req.principal.user)));

  r.get('/notifications', ok((req) => ctx.notify.list(req.principal.user.id, req.property.id)));
  r.post('/notifications/read', empty((req) => ctx.notify.markRead(req.principal.user.id, req.property.id, read(req.body, { ids: idList('ids') }).ids)));
  r.get('/activity', ok((req) => ctx.log.listActivity(req.property.id, number(req, 'limit', 50, 1, 200))));

  r.post('/assistant', ok((req) => { ctx.limiter.take(`ask:${req.principal.key}`, 60, 60_000); return ctx.assistant.ask(req.property, text('a question', 500)(req), req.principal); }));
  r.post('/emergency', created((req) => {
    const b = read(req.body, { roomId: id('a room'), details: str('what is happening', { max: 2000 }) }, ['details']);
    const found = ctx.router.classify(b.details, { staff: true });
    const known = found.kind === 'emergency' ? found.items[0] : null;
    const room = b.roomId ? ctx.rooms.get(req.property, b.roomId) : null;
    return ctx.router.emergency(req.property, { type: found.emergency ?? 'other', title: known?.title ?? 'Emergency reported by staff', text: b.details, room, actor: req.actor, source: 'staff' });
  }));

  // Management
  const days = (req, options, fallback) => { const v = Number(param(req, 'days', String(fallback))); if (!options.includes(v)) throw E.badRequest(`days must be one of: ${options.join(', ')}.`); return v; };
  r.get('/insights', manager, ok((req) => ctx.overview.insights(req.property, days(req, [7, 30, 90], 30))));
  r.get('/revenue', manager, ok((req) => ctx.revenue.get(req.property, days(req, [7, 30, 90], 30))));
  r.post('/revenue/suggestions/:id/accept', manager, ok((req) => ctx.revenue.decide(req.property, req.params.id, 'accepted', req.actor)));
  r.post('/revenue/suggestions/:id/dismiss', manager, ok((req) => ctx.revenue.decide(req.property, req.params.id, 'dismissed', req.actor)));
  r.get('/reviews', manager, ok((req) => ctx.reviews.list(req.property, choice(req, 'status', ['unanswered', 'all'], 'all'))));
  r.post('/reviews/:id/draft', manager, ok((req) => ctx.reviews.draft(req.property, req.params.id)));
  r.post('/reviews/:id/respond', manager, ok((req) => ctx.reviews.respond(req.property, req.params.id, read(req.body, { response: str('a response', { max: 4000 }) }, ['response']).response, req.actor)));
  r.get('/audit', manager, ok((req) => ctx.log.listAudit(req.principal.user, req.property.id, number(req, 'limit', 100, 1, 500))));
  r.get('/team', manager, ok((req) => ctx.people.team(req.principal.user)));

  // Administration
  r.get('/portfolio', admin, ok((req) => ctx.overview.portfolio(req.principal.user, days(req, [7, 30, 90], 30))));
  const role = oneOf('role', ['admin', 'manager', 'staff']);
  const department = oneOf('department', DEPARTMENTS, { nullable: true });
  r.post('/team', admin, created((req) => {
    const b = read(req.body, { name: str('a name', { max: 120 }), email: V.email(), role, department, propertyIds: idList('hotels') }, ['name', 'email', 'role']);
    return ctx.people.createMember(req.principal.user.org_id, b, req.actor);
  }));
  r.patch('/team/:id', admin, ok((req) => ctx.people.updateMember(req.principal.user, req.params.id, read(req.body, { role, department, propertyIds: idList('hotels'), active: bool('active') }), req.actor)));

  r.post('/team/:id/reset-password', admin, ok((req) => { ctx.limiter.take(`reset:${req.principal.key}`, 30, 60_000); return ctx.people.resetPassword(req.principal.user, req.params.id, req.actor); }));

  const ownProperty = (req, wanted) => { const p = req.properties.find((x) => x.id === wanted); if (!p) throw E.notFound('That hotel'); return p; };
  const COLUMN = { name: 'name', wifiName: 'wifi_name', wifiPassword: 'wifi_password', checkInTime: 'check_in_time', checkOutTime: 'check_out_time', phone: 'phone', quietHoursStart: 'quiet_hours_start', quietHoursEnd: 'quiet_hours_end' };
  r.patch('/properties/:id', admin, ok((req) => {
    const property = ownProperty(req, req.params.id);
    const b = read(req.body, {
      name: str('a hotel name', { max: 120 }), wifiName: str('a wifi name', { max: 64, min: 0 }), wifiPassword: str('a wifi password', { max: 64, min: 0 }), checkInTime: V.time('check-in time'), checkOutTime: V.time('check-out time'),
      phone: str('a phone number', { max: 40, min: 0 }), quietHoursStart: V.time('start of quiet hours'), quietHoursEnd: V.time('end of quiet hours'),
    });
    const changed = Object.keys(b).filter((k) => b[k] !== property[k]);
    if (changed.length) {
      db.tx(() => {
        db.update('properties', property.id, Object.fromEntries(changed.map((k) => [COLUMN[k], b[k]])));
        ctx.log.audit(req.actor, 'property.updated', property.name, `Changed: ${changed.map((k) => k.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`)).join(', ')}`, property.id);
      });
    }
    return ctx.people.getProperty(property.id);
  }));

  r.get('/integrations/keys', admin, ok((req) => ctx.integrations.listKeys(req.principal.user)));
  r.post('/integrations/keys', admin, created((req) => {
    const b = read(req.body, { name: str('a name for this key', { max: 80 }), propertyId: str('a hotel', { max: 64 }) }, ['name', 'propertyId']);
    return ctx.integrations.createKey(req.principal.user, ownProperty(req, b.propertyId), b.name, req.actor);
  }));
  r.delete('/integrations/keys/:id', admin, empty((req) => ctx.integrations.deleteKey(req.principal.user, req.params.id, req.actor)));
  r.post('/integrations/import', admin, ok((req) => {
    if (typeof req.body?.csv !== 'string' || !req.body.csv.trim()) throw E.invalid('Choose a CSV file, or paste its contents.');
    const b = read(req.body, { propertyId: str('a hotel', { max: 64 }), kind: oneOf('import type', ['rooms', 'reservations']), dryRun: bool('dry run') }, ['propertyId', 'kind']);
    return ctx.integrations.importCsv(ownProperty(req, b.propertyId), { kind: b.kind, csv: req.body.csv, dryRun: b.dryRun ?? false }, req.actor);
  }));

  // Demo controls
  const demoOnly = (req, res, next) => next(ctx.demo ? undefined : E.notFound('That page'));
  r.get('/demo/simulation', demoOnly, admin, ok(() => ({ running: ctx.demo.running() })));
  r.post('/demo/simulation', demoOnly, admin, ok((req) => {
    const { running } = read(req.body, { running: bool('running') }, ['running']);
    if (running) ctx.demo.start(); else ctx.demo.stop();
    return { running: ctx.demo.running() };
  }));
  r.post('/demo/reset', demoOnly, admin, ok((req) => {
    ctx.limiter.take('demo-reset', 6, 60_000, 'The demo was reset a moment ago. Wait a minute and try again.');
    ctx.demo.reset();
    ctx.log.audit(req.actor, 'demo.reset', 'Demo data');
    return { ok: true };
  }));
  return r;
};
