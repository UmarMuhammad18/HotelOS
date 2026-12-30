'use strict';
const crypto = require('node:crypto');
const P = require('./present');
const E = require('../lib/errors');
const { parseCsv, CsvError } = require('../lib/csv');
const { newId, sha256 } = require('../lib/ids');
const { iso, isDate, plusMinutes } = require('../lib/time');
const { HOUSEKEEPING, LANGUAGES } = require('../lib/enums');

const MAX_ROWS = 5000;
const MAX_BYTES = 1_500_000;

const COLUMNS = {
  rooms: {
    number: ['number', 'room', 'room number', 'room no', 'roomnumber'], floor: ['floor', 'level'], type: ['type', 'room type', 'roomtype', 'category'],
    rate: ['rate', 'nightly rate', 'price', 'base rate'], note: ['note', 'notes', 'comment'],
  },
  reservations: {
    bookingRef: ['booking ref', 'booking reference', 'bookingref', 'reference', 'ref', 'confirmation', 'confirmation number', 'reservation', 'reservation id', 'reservation number', 'booking'],
    firstName: ['first name', 'firstname', 'given name', 'forename'], lastName: ['last name', 'lastname', 'surname', 'family name'], guestName: ['guest', 'guest name', 'name', 'full name'],
    email: ['email', 'e mail', 'email address'], phone: ['phone', 'telephone', 'mobile', 'phone number'], checkIn: ['check in', 'checkin', 'arrival', 'arrival date', 'from', 'check in date'],
    checkOut: ['check out', 'checkout', 'departure', 'departure date', 'to', 'check out date'], roomNumber: ['room', 'room number', 'room no', 'roomnumber'], roomType: ['room type', 'roomtype', 'type', 'category'],
    adults: ['adults', 'guests', 'pax', 'persons'], rate: ['rate', 'nightly rate', 'price per night'], source: ['source', 'channel'], vip: ['vip'], language: ['language', 'lang'], status: ['status', 'state'], notes: ['notes', 'note', 'comments', 'remarks'],
  },
};
const REQUIRED = { rooms: [['number', 'number']], reservations: [['bookingRef', 'booking_ref'], ['checkIn', 'check_in'], ['checkOut', 'check_out']] };
const TYPES = { standard: 'standard', std: 'standard', classic: 'standard', double: 'standard', twin: 'standard', single: 'standard', deluxe: 'deluxe', dlx: 'deluxe', superior: 'deluxe', executive: 'deluxe', suite: 'suite', ste: 'suite', 'junior suite': 'suite' };
const STATUS = { booked: 'booked', confirmed: 'booked', reserved: 'booked', 'in house': 'in_house', inhouse: 'in_house', 'checked in': 'in_house', departed: 'departed', 'checked out': 'departed', cancelled: 'cancelled', canceled: 'cancelled' };
const words = (s) => s.trim().toLowerCase().replace(/[_\-./]+/g, ' ').replace(/\s+/g, ' ');

function readDate(v, label) {
  let m;
  if (isDate(v)) return v;
  if ((m = v.match(/^(\d{4}-\d{2}-\d{2})[T ]/)) && isDate(m[1])) return m[1];
  if ((m = v.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/))) {
    const d = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (isDate(d)) return d;
  }
  throw E.invalid(`${label} "${v}" is not a date. Use 2026-05-31 or 31/05/2026.`);
}
function readMoney(v, label) {
  const clean = v.replace(/[£$€\s]/g, '').replace(/,(?=\d{3}(\D|$))/g, '');
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(clean)) throw E.invalid(`${label} "${v}" is not an amount. Use a number like 145 or 145.50.`);
  return Math.round(Number(clean) * 100);
}
const readType = (v) => { const t = TYPES[words(v).replace(/ room$/, '')]; if (!t) throw E.invalid(`Room type "${v}" is not known. Use standard, deluxe or suite.`); return t; };
const readBool = (v) => /^(1|y|yes|true|vip|x)$/i.test(v.trim());
const within = (v, max, label) => { if (v.length > max) throw E.invalid(`${label} is longer than ${max} characters.`); return v; };

module.exports = (ctx) => {
  const { db } = ctx;

  const readers = {
    rooms(property, r) {
      const number = within(r.number, 12, 'Room number');
      const floor = r.floor === undefined ? undefined : Number(r.floor.replace(/^(g|ground)$/i, '0'));
      if (floor !== undefined && (!Number.isInteger(floor) || floor < -5 || floor > 200)) throw E.invalid(`Floor "${r.floor}" is not a whole number.`);
      const existing = ctx.rooms.byNumber(property.id, number);
      const digits = number.match(/^(\d{1,2})\d{2}$/);
      const fields = {};
      if (floor !== undefined) fields.floor = floor; else if (!existing) fields.floor = digits ? Number(digits[1]) : 0;
      if (r.type) fields.type = readType(r.type); else if (!existing) fields.type = 'standard';
      if (r.rate) fields.rate_minor = readMoney(r.rate, 'Rate');
      if (r.note) fields.note = within(r.note, 500, 'Note');
      if (existing) db.update('rooms', existing.id, fields);
      else db.insert('rooms', { id: newId('rm'), property_id: property.id, number, ...fields });
      return !existing;
    },
    reservations(property, r) {
      let { firstName, lastName } = r;
      if (!lastName && r.guestName) {
        // "Harrington, James" or "James Harrington"
        const [a, b] = r.guestName.includes(',') ? r.guestName.split(',').map((s) => s.trim()).reverse() : [r.guestName.trim().split(/\s+/).slice(0, -1).join(' '), r.guestName.trim().split(/\s+/).at(-1)];
        firstName ??= a; lastName = b;
      }
      if (!lastName) throw E.invalid('The guest needs a last name.');
      const input = {
        bookingRef: within(r.bookingRef, 40, 'Booking reference'), firstName: within(firstName || 'Guest', 80, 'First name'), lastName: within(lastName, 80, 'Last name'),
        checkIn: readDate(r.checkIn, 'Check-in'), checkOut: readDate(r.checkOut, 'Check-out'),
      };
      if (r.email) { within(r.email, 254, 'Email'); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email)) throw E.invalid(`Email "${r.email}" is not valid.`); input.email = r.email.toLowerCase(); }
      if (r.phone) input.phone = within(r.phone, 40, 'Phone');
      if (r.roomNumber) input.roomNumber = r.roomNumber;
      if (r.roomType) input.roomType = readType(r.roomType);
      if (r.adults) { input.adults = Number(r.adults); if (!Number.isInteger(input.adults) || input.adults < 1 || input.adults > 20) throw E.invalid(`Adults "${r.adults}" must be a number from 1 to 20.`); }
      if (r.rate) input.rateMinor = readMoney(r.rate, 'Rate');
      if (r.source) input.source = within(r.source, 60, 'Source');
      if (r.vip) input.vip = readBool(r.vip);
      if (r.notes) input.notes = within(r.notes, 2000, 'Notes');
      if (r.language) { input.language = r.language.toLowerCase().slice(0, 2); if (!LANGUAGES.includes(input.language)) throw E.invalid(`Language "${r.language}" is not known. Use a two-letter code like en or fr.`); }
      if (r.status) { input.status = STATUS[words(r.status)]; if (!input.status) throw E.invalid(`Status "${r.status}" is not known. Use booked, in house, departed or cancelled.`); }
      return ctx.stays.upsert(property, input).created;
    },
  };

  function importCsv(property, { kind, csv, dryRun }, actor) {
    if (Buffer.byteLength(csv) > MAX_BYTES) throw new E.ApiError(413, 'file_too_large', 'This file is larger than 1.5 MB. Split it and import the parts.');
    let table;
    try { table = parseCsv(csv); } catch (err) { if (err instanceof CsvError) return { rows: 0, created: 0, updated: 0, errors: [{ line: err.line, message: err.message }], dryRun }; throw err; }
    if (!table.length) throw E.invalid('This file is empty. Add a header row and at least one row of data.');
    if (table.length - 1 > MAX_ROWS) throw E.invalid(`This file has ${table.length - 1} rows. Import up to ${MAX_ROWS} at a time.`);
    const [header, ...rows] = table;
    const columns = header.fields.map((h) => Object.entries(COLUMNS[kind]).find(([, names]) => names.includes(words(h)))?.[0] ?? null);
    const missing = REQUIRED[kind].filter(([key]) => !columns.includes(key)).map(([, label]) => label);
    if (kind === 'reservations' && !columns.includes('lastName') && !columns.includes('guestName')) missing.push('last_name');
    if (missing.length) throw E.invalid(`The header row is missing: ${missing.join(', ')}. See "Columns in this file" for the names we accept.`);

    const work = () => {
      const result = { rows: rows.length, created: 0, updated: 0, errors: [], dryRun };
      const seen = new Map();
      for (const { line, fields } of rows) {
        const record = {};
        columns.forEach((key, i) => { if (key && fields[i] !== undefined && fields[i].trim() !== '' && record[key] === undefined) record[key] = fields[i].trim(); });
        try {
          if (fields.length > columns.length && fields.slice(columns.length).some((f) => f.trim())) throw E.invalid(`This row has ${fields.length} values but the header has ${columns.length}. Put quotes around values that contain commas.`);
          for (const [key, label] of REQUIRED[kind]) if (!record[key]) throw E.invalid(`${label} is empty.`);
          const id = (record.number ?? record.bookingRef).toLowerCase();
          if (seen.has(id)) throw E.invalid(`"${record.number ?? record.bookingRef}" is already on line ${seen.get(id)}.`);
          seen.set(id, line);
          const created = db.tx(() => readers[kind](property, record));
          if (created) result.created += 1; else result.updated += 1;
        } catch (err) {
          if (!(err instanceof E.ApiError)) throw err;
          if (result.errors.length < 200) result.errors.push({ line, message: err.message.slice(0, 280) });
        }
      }
      return result;
    };
    if (dryRun) return db.dryRun(work);
    return db.tx(() => {
      const result = work();
      ctx.log.audit(actor, `import.${kind}`, property.name, `${result.created} added, ${result.updated} updated, ${result.errors.length} skipped`, property.id);
      return result;
    });
  }

  return {
    importCsv,
    listKeys: (user) => db.all('SELECT * FROM api_keys WHERE org_id = ? ORDER BY created_at DESC', user.org_id).map(P.apiKey),
    createKey(user, property, name, actor) {
      const secret = `hos_${crypto.randomBytes(24).toString('base64url')}`;
      const row = { id: newId('key'), org_id: user.org_id, property_id: property.id, name, prefix: secret.slice(0, 10), hash: sha256(secret), last_used_at: null, created_at: iso() };
      db.tx(() => { db.insert('api_keys', row); ctx.log.audit(actor, 'key.created', name, `Starts with ${row.prefix}`, property.id); });
      return { ...P.apiKey(row), secret };
    },
    deleteKey(user, id, actor) {
      const row = db.get('SELECT * FROM api_keys WHERE id = ? AND org_id = ?', id, user.org_id);
      if (!row) throw E.notFound('That key');
      db.tx(() => { db.run('DELETE FROM api_keys WHERE id = ?', id); ctx.log.audit(actor, 'key.deleted', row.name, null, row.property_id); });
    },
    authenticateKey(secret) {
      const row = typeof secret === 'string' && /^hos_[\w-]{20,60}$/.test(secret) ? db.get('SELECT * FROM api_keys WHERE hash = ?', sha256(secret)) : null;
      if (!row || !ctx.people.demoOk(row.property_id)) throw E.unauthorised('This API key is not valid. Create a new one under Settings.', 'invalid_key');
      if (!row.last_used_at || Date.now() - Date.parse(row.last_used_at) > 60_000) db.run('UPDATE api_keys SET last_used_at = ? WHERE id = ?', iso(), row.id);
      return { key: `k:${row.id}`, property: ctx.people.getProperty(row.property_id), actor: { kind: 'system', name: row.name, orgId: row.org_id } };
    },
    /** Runs fn once per key. A repeat gets the first answer back. */
    once(property, key, fn) {
      return db.tx(() => {
        db.run('DELETE FROM inbound_events WHERE created_at < ?', plusMinutes(new Date(), -2880));
        const known = db.get('SELECT response FROM inbound_events WHERE property_id = ? AND key = ?', property.id, key);
        if (known) return { repeated: true, body: JSON.parse(known.response) };
        const body = fn();
        db.insert('inbound_events', { property_id: property.id, key, response: JSON.stringify(body), created_at: iso() });
        return { repeated: false, body };
      });
    },
    HOUSEKEEPING,
  };
};
