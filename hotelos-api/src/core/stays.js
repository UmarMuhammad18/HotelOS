'use strict';
/** Reservations, check-in, check-out, the folio and offers. */
const P = require('./present');
const E = require('../lib/errors');
const { newId } = require('../lib/ids');
const { iso, addDays, localDate, zoned, longDay } = require('../lib/time');

const money = (minor, currency) => new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(minor / 100);
const TYPE_ORDER = ['standard', 'deluxe', 'suite'];

module.exports = (ctx) => {
  const { db } = ctx;
  const row = (id) => db.get(`${P.STAY_SQL} WHERE s.id = ?`, id);
  const find = (property, id) => { const r = row(id); if (!r || r.property_id !== property.id) throw E.notFound('That stay'); return r; };
  const guestName = (id) => { const g = db.get('SELECT first_name, last_name FROM guests WHERE id = ?', id); return `${g.first_name} ${g.last_name}`; };

  /** Price of one night: an accepted rate change first, then the usual rate for that kind of room. */
  function rateFor(propertyId, roomType, date) {
    const set = db.get('SELECT rate_minor FROM rates WHERE property_id = ? AND room_type = ? AND date = ?', propertyId, roomType, date);
    return set?.rate_minor ?? baseRate(propertyId, roomType);
  }
  const baseRate = (propertyId, roomType) => db.get('SELECT CAST(ROUND(AVG(rate_minor)) AS INTEGER) AS r FROM rooms WHERE property_id = ? AND type = ?', propertyId, roomType).r ?? 0;

  function postNights(stay) {
    if (db.get("SELECT 1 FROM folio_lines WHERE stay_id = ? AND category = 'room'", stay.id)) return;
    for (let d = stay.check_in; d < stay.check_out; d = addDays(d, 1)) {
      addLine(stay, { date: d, description: 'Room', category: 'room', amountMinor: stay.rate_minor ?? rateFor(stay.property_id, stay.room_type, d) });
    }
  }
  function addLine(stay, { date, description, category, amountMinor, externalId = null }) {
    db.insert('folio_lines', { id: newId('fol'), stay_id: stay.id, property_id: stay.property_id, date, description, category, amount_minor: amountMinor, external_id: externalId, created_at: iso() });
  }
  function folio(stayId, currency) {
    const { leaving_on: leavingOn, leaving_until: until } = db.get('SELECT leaving_on, leaving_until FROM stays WHERE id = ?', stayId);
    const lines = db.all("SELECT * FROM folio_lines WHERE stay_id = ? ORDER BY date, category = 'payment', rowid", stayId)
      .filter((l) => !(l.category === 'room' && leavingOn && until > iso() && l.date >= leavingOn))
      .map((l) => ({ id: l.id, date: l.date, description: l.description, category: l.category, amountMinor: l.amount_minor }));
    const total = lines.filter((l) => l.category !== 'payment').reduce((n, l) => n + l.amountMinor, 0);
    const paid = -lines.filter((l) => l.category === 'payment').reduce((n, l) => n + l.amountMinor, 0);
    return { currency, lines, totalMinor: total, paidMinor: paid, balanceMinor: total - paid };
  }

  const available = (date, checkOut) => (checkOut > date);
  function checkIn(property, stayId, roomId, actor) {
    return db.tx(() => {
      const stay = find(property, stayId);
      const today = localDate(new Date(), property.timezone);
      if (stay.status !== 'booked') throw E.conflict('not_booked', stay.status === 'in_house' ? 'This guest is already checked in.' : 'This booking is closed, so it cannot be checked in.');
      if (stay.check_in > today) throw E.conflict('too_early', `This booking starts on ${longDay(stay.check_in)}. Change the arrival date first if they are staying early.`);
      if (!available(today, stay.check_out)) throw E.conflict('booking_over', 'This booking has already ended. Add a new booking for tonight.');
      const room = db.get('SELECT * FROM rooms WHERE id = ? AND property_id = ?', roomId, property.id);
      if (!room) throw E.notFound('That room');
      if (room.out_of_order) throw E.conflict('room_out_of_order', `Room ${room.number} is out of order. Choose another room.`);
      if (db.get("SELECT 1 FROM stays WHERE room_id = ? AND status = 'in_house'", roomId)) throw E.conflict('room_occupied', `Room ${room.number} still has a guest in it. Choose another room.`);
      if (room.housekeeping === 'dirty' || room.housekeeping === 'cleaning') throw E.conflict('room_not_ready', `Room ${room.number} is not clean yet. Choose a ready room, or mark it clean first.`);
      db.run("UPDATE stays SET status = 'in_house', room_id = ?, checked_in_at = ? WHERE id = ?", roomId, iso(), stayId);
      // Anyone else pencilled in for this room on these nights needs a new one.
      db.run("UPDATE stays SET room_id = NULL WHERE room_id = ? AND id != ? AND status = 'booked' AND check_in < ?", roomId, stayId, stay.check_out);
      db.run('UPDATE rooms SET do_not_disturb = 0, touched_at = CASE WHEN ? THEN touched_at ELSE ? END WHERE id = ?', actor.simulated ? 1 : 0, iso(), roomId);
      const fresh = row(stayId);
      postNights(fresh);
      ensureOffers(property, fresh);
      ctx.log.activity(property.id, actor, `Checked in ${guestName(stay.guest_id)}`, room.number);
      ctx.rooms.announce(roomId);
      ctx.suggestions.refreshForStay(property, stayId);
      return P.stay(row(stayId));
    });
  }

  /**
   * Leaving early takes off the nights that will not be slept, but the first night always stands. If the bill is unpaid, the stay is
   * left as it is and only marked, so the folio, this message, the payment page and the desk all ask for the shorter bill until midnight.
   */
  function checkOut(property, stayId, actor, { force = false } = {}) {
    const result = db.tx(() => {
      const stay = find(property, stayId);
      if (stay.status !== 'in_house') throw E.conflict('not_in_house', stay.status === 'departed' ? 'This guest has already checked out.' : 'This guest has not checked in yet.');
      const today = localDate(new Date(), property.timezone);
      const earliest = today > stay.check_in ? today : addDays(stay.check_in, 1);
      const early = earliest < stay.check_out;
      const checkOutDate = early ? earliest : stay.check_out;
      db.run('UPDATE stays SET leaving_on = ?, leaving_until = ? WHERE id = ?', early ? checkOutDate : null, early ? iso(zoned(addDays(today, 1), '00:00', property.timezone)) : null, stayId);
      const { balanceMinor } = folio(stayId, property.currency);
      if (balanceMinor > 0 && !force) return { due: balanceMinor };
      if (early) db.run("DELETE FROM folio_lines WHERE stay_id = ? AND category = 'room' AND date >= ?", stayId, checkOutDate);
      const now = iso();
      db.run("UPDATE stays SET status = 'departed', check_out = ?, checked_out_at = ?, leaving_on = NULL, leaving_until = NULL WHERE id = ?", checkOutDate, now, stayId);
      if (checkOutDate !== stay.check_out) ctx.log.activity(property.id, actor, 'Stay shortened: leaving early', stay.room_number);
      db.run("UPDATE suggestions SET status = 'dismissed', decided_at = ? WHERE stay_id = ? AND status = 'pending'", now, stayId);
      ctx.log.activity(property.id, actor, actor.kind === 'guest' ? 'Checked out from their phone' : `Checked out ${guestName(stay.guest_id)}`, stay.room_number);
      if (force && balanceMinor > 0) ctx.log.audit(actor, 'stay.checked_out_unpaid', stay.booking_ref, `${money(balanceMinor, property.currency)} left on the bill`, property.id);
      if (stay.room_id) {
        db.run("UPDATE rooms SET housekeeping = 'dirty', do_not_disturb = 0, touched_at = CASE WHEN ? THEN touched_at ELSE ? END WHERE id = ?", actor.simulated ? 1 : 0, now, stay.room_id);
        turnover(property, stay, today, actor);
        ctx.rooms.announce(stay.room_id);
      }
      return { stay: P.stay(row(stayId)) };
    });
    if (result.due) throw E.conflict('balance_due', `${money(result.due, property.currency)} is still to pay on this bill.`);
    return result.stay;
  }

  function turnover(property, stay, today, actor) {
    const next = db.get("SELECT 1 FROM stays WHERE room_id = ? AND status = 'booked' AND check_in = ?", stay.room_id, today);
    const readyBy = zoned(today, property.checkInTime, property.timezone).toISOString();
    const inThreeHours = new Date(Date.now() + 3 * 3_600_000).toISOString();
    ctx.tasks.create(property, {
      title: `Turn over room ${stay.room_number}`, description: next ? 'Guest has checked out. Someone else arrives in this room today.' : 'Guest has checked out.',
      department: 'housekeeping', priority: next ? 'high' : 'normal', source: 'system', issue: 'turnover', roomId: stay.room_id, noGuest: true,
      dueAt: next && readyBy > iso() ? readyBy : inThreeHours, createdText: 'Created when the guest checked out', activityText: 'Room needs turning over',
    }, { kind: 'system', name: 'HotelOS', simulated: actor.simulated });
  }

  function offersFor(property, stay) {
    const today = localDate(new Date(), property.timezone);
    const list = [];
    const next = TYPE_ORDER[TYPE_ORDER.indexOf(stay.room_type) + 1];
    if (next && stay.check_out > addDays(today, 1)) {
      const step = rateFor(property.id, next, today) - rateFor(property.id, stay.room_type, today);
      if (step > 0) {
        list.push({ kind: 'upgrade', title: next === 'suite' ? 'Move up to a suite' : 'Move up to a deluxe room', description: 'More space for the rest of your stay. We move your bags for you, and the price below is the total for your remaining nights.', price_minor: Math.round((step * 0.6 * Math.max(1, P.nightsOf(today, stay.check_out))) / 500) * 500 });
      }
    }
    const [h, m] = property.checkOutTime.split(':');
    if (Number(h) + 3 < 24) list.push({ kind: 'late_checkout', title: `Keep your room until ${String(Number(h) + 3).padStart(2, '0')}:${m}`, description: `Checkout is normally ${property.checkOutTime}. Stay three hours longer on your last day.`, price_minor: 3500 });
    list.push({ kind: 'dining', title: 'Dinner for two', description: 'Three courses in the restaurant on an evening of your choice. We message you to agree a time.', price_minor: 7800 });
    if (ctx.people.usersAt(property.id).some((u) => u.department === 'spa')) {
      list.push({ kind: 'spa', title: 'An hour in the spa', description: 'A 60-minute massage. The spa messages you to agree a time.', price_minor: 8500 });
    }
    return list;
  }
  function ensureOffers(property, stay) {
    if (db.get('SELECT 1 FROM offers WHERE stay_id = ?', stay.id)) return;
    for (const o of offersFor(property, stay)) db.insert('offers', { id: newId('ofr'), stay_id: stay.id, ...o, status: 'available' });
  }

  const OFFER_TASK = {
    upgrade: ['front_desk', 'Arrange a room upgrade', 'room_move'], late_checkout: ['front_desk', 'Late checkout agreed', 'late_checkout'],
    dining: ['food_beverage', 'Book dinner for two', 'restaurant'], spa: ['spa', 'Book a 60-minute massage', 'spa'],
  };
  function acceptOffer(property, stay, offerId, actor) {
    return db.tx(() => {
      const offer = db.get('SELECT * FROM offers WHERE id = ? AND stay_id = ?', offerId, stay.id);
      if (!offer) throw E.notFound('That offer');
      if (offer.status === 'accepted') return P.offer(offer); // a double tap must not charge twice
      if (stay.status !== 'in_house') throw E.conflict('not_in_house', 'Offers open once you have checked in.');
      db.run("UPDATE offers SET status = 'accepted' WHERE id = ?", offerId);
      const category = { dining: 'food', spa: 'spa' }[offer.kind] ?? 'extras';
      addLine(stay, { date: localDate(new Date(), property.timezone), description: offer.title, category, amountMinor: offer.price_minor });
      const [department, title, issue] = OFFER_TASK[offer.kind];
      ctx.tasks.create(property, {
        title, description: `${offer.title}, ${money(offer.price_minor, property.currency)}. Already on the bill.`, department, issue, source: 'guest', autoRouted: true,
        stayId: stay.id, guestId: stay.guest_id, guestTitle: offer.title, guestText: 'Added to your bill.', activityText: `Accepted an offer: ${offer.title}`,
      }, actor);
      return P.offer({ ...offer, status: 'accepted' });
    });
  }

  /**
   * Adds or updates one reservation. Used by CSV import and by connected systems, keyed on the booking reference.
   * Returns { stay, created }.
   */
  function upsert(property, input) {
    const { bookingRef } = input;
    const existing = db.get('SELECT * FROM stays WHERE property_id = ? AND booking_ref = ?', property.id, bookingRef);
    if (!existing) for (const [key, label] of [['firstName', 'first name'], ['lastName', 'last name'], ['checkIn', 'check-in date'], ['checkOut', 'check-out date']]) if (!input[key]) throw E.invalid(`A new reservation needs a ${label}.`);
    const checkInDate = input.checkIn ?? existing.check_in;
    const checkOutDate = input.checkOut ?? existing.check_out;
    if (checkOutDate <= checkInDate) throw E.invalid('Check-out must be after check-in.');
    if (P.nightsOf(checkInDate, checkOutDate) > 365) throw E.invalid('A stay can be up to 365 nights.');
    let room;
    if (input.roomNumber) {
      room = ctx.rooms.byNumber(property.id, input.roomNumber);
      if (!room) throw E.invalid(`There is no room ${input.roomNumber} at this hotel.`);
    }
    const status = input.status ?? existing?.status ?? 'booked';
    const roomId = input.roomNumber === null ? null : room?.id ?? existing?.room_id ?? null;
    if (status === 'in_house' && !roomId) throw E.invalid('A guest who is in house needs a room number.');
    if (roomId && (status === 'booked' || status === 'in_house')) {
      const clash = db.get("SELECT booking_ref FROM stays WHERE room_id = ? AND id IS NOT ? AND status IN ('booked','in_house') AND check_in < ? AND check_out > ?", roomId, existing?.id ?? null, checkOutDate, checkInDate);
      if (clash) throw E.invalid(`Room ${room?.number ?? ''} is already taken on those dates by booking ${clash.booking_ref}.`.replace('Room  ', 'That room '));
      if (status === 'in_house' && db.get("SELECT 1 FROM stays WHERE room_id = ? AND id IS NOT ? AND status = 'in_house'", roomId, existing?.id ?? null)) throw E.invalid('That room still has another guest in it.');
    }
    return db.tx(() => {
      const now = iso();
      let guestId = existing?.guest_id;
      const g = {};
      for (const [from, to] of [['firstName', 'first_name'], ['lastName', 'last_name'], ['email', 'email'], ['phone', 'phone'], ['language', 'language'], ['notes', 'notes'], ['loyaltyTier', 'loyalty_tier']]) if (input[from] !== undefined && input[from] !== null) g[to] = input[from];
      if (input.vip !== undefined) g.vip = input.vip ? 1 : 0;
      if (!guestId && input.email) {
        // A returning guest keeps one profile, matched on email and surname.
        guestId = db.get('SELECT id FROM guests WHERE property_id = ? AND email = ? AND last_name = ? COLLATE NOCASE AND anonymised_at IS NULL', property.id, input.email, input.lastName)?.id;
      }
      if (guestId) db.update('guests', guestId, g);
      else { guestId = newId('gst'); db.insert('guests', { id: guestId, property_id: property.id, created_at: now, ...g }); }

      const fields = {
        room_id: roomId, room_type: room?.type ?? input.roomType ?? existing?.room_type ?? 'standard', status, check_in: checkInDate, check_out: checkOutDate,
        leaving_on: null, leaving_until: null, adults: input.adults ?? existing?.adults ?? 1, rate_minor: input.rateMinor ?? existing?.rate_minor ?? null, source: input.source ?? existing?.source ?? 'import',
      };
      const id = existing?.id ?? newId('sty');
      if (status === 'in_house' && existing?.status !== 'in_house') fields.checked_in_at = now;
      if (status === 'departed' && existing?.status !== 'departed') fields.checked_out_at = now;
      if (existing) db.update('stays', id, fields);
      else db.insert('stays', { id, property_id: property.id, guest_id: guestId, booking_ref: bookingRef, created_at: now, ...fields });
      const fresh = row(id);
      if (status === 'in_house') { syncNights(fresh, existing); ensureOffers(property, fresh); }
      if (status === 'departed' && !existing) postNights(fresh);
      if (existing?.status === 'in_house' && status === 'departed' && roomId) {
        db.run("UPDATE rooms SET housekeeping = 'dirty', do_not_disturb = 0 WHERE id = ?", roomId);
        turnover(property, { ...fresh, room_number: fresh.room_number }, localDate(new Date(), property.timezone), { kind: 'system', name: 'HotelOS' });
      }
      for (const r of new Set([existing?.room_id, roomId])) if (r) ctx.rooms.announce(r);
      if (status === 'in_house' || (status === 'booked' && checkInDate === localDate(new Date(), property.timezone))) ctx.suggestions.refreshForStay(property, id);
      return { stay: P.stay(row(id)), created: !existing };
    });
  }
  /** Extending or shortening an in-house stay adds or removes unslept nights and leaves the rest of the bill alone. */
  function syncNights(stay, before) {
    postNights(stay);
    if (!before || before.status !== 'in_house') return;
    db.run("DELETE FROM folio_lines WHERE stay_id = ? AND category = 'room' AND (date >= ? OR date < ?)", stay.id, stay.check_out, stay.check_in);
    const have = new Set(db.all("SELECT date FROM folio_lines WHERE stay_id = ? AND category = 'room'", stay.id).map((l) => l.date));
    for (let d = stay.check_in; d < stay.check_out; d = addDays(d, 1)) {
      if (!have.has(d)) addLine(stay, { date: d, description: 'Room', category: 'room', amountMinor: stay.rate_minor ?? rateFor(stay.property_id, stay.room_type, d) });
    }
  }

  return {
    row, find, guestName, rateFor, baseRate, folio, addLine, postNights, checkIn, checkOut, ensureOffers, acceptOffer, upsert, money,
    offers: (stayId) => db.all('SELECT * FROM offers WHERE stay_id = ? ORDER BY rowid', stayId).map(P.offer),
  };
};
