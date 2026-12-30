'use strict';
const { invalid } = require('./errors');
const { isDate, isTime } = require('./time');

/**
 * Small field readers. Each returns the cleaned value, or undefined when the field was not sent,
 * and throws a 422 that names the field in words.
 */
const str = (label, { max = 200, min = 1, nullable = false } = {}) => (v) => {
  if (v === undefined) return undefined;
  if (v === null || (typeof v === 'string' && v.trim() === '')) {
    if (nullable) return null;
    if (min === 0) return '';
    throw invalid(`Enter ${label}.`);
  }
  if (typeof v !== 'string') throw invalid(`${cap(label)} must be text.`);
  // eslint-disable-next-line no-control-regex
  const clean = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (clean.length < min) throw invalid(min === 1 ? `Enter ${label}.` : `${cap(label)} must be at least ${min} characters.`);
  if (clean.length > max) throw invalid(`${cap(label)} must be ${max} characters or fewer.`);
  return clean;
};
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const oneOf = (label, values, { nullable = false } = {}) => (v) => {
  if (v === undefined) return undefined;
  if (nullable && (v === null || v === '')) return null;
  if (!values.includes(v)) throw invalid(`${cap(label)} must be one of: ${values.join(', ')}.`);
  return v;
};
const bool = (label) => (v) => {
  if (v === undefined) return undefined;
  if (typeof v !== 'boolean') throw invalid(`${cap(label)} must be true or false.`);
  return v;
};
const int = (label, { min = 0, max = 1_000_000, nullable = false } = {}) => (v) => {
  if (v === undefined) return undefined;
  if (nullable && (v === null || v === '')) return null;
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (!Number.isInteger(n) || n < min || n > max) throw invalid(`${cap(label)} must be a whole number from ${min} to ${max}.`);
  return n;
};
const email = (label = 'an email address', opts = {}) => (v) => {
  const s = str(label, { max: 254, ...opts })(v);
  if (!s) return s;
  if (!/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/.test(s)) throw invalid('Enter an email address like name@example.com.');
  return s.toLowerCase();
};
const dateTime = (label) => (v) => {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const ms = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? Date.parse(v) : NaN;
  if (Number.isNaN(ms)) throw invalid(`${cap(label)} must be a date and time like 2026-05-01T14:30:00Z.`);
  return new Date(ms).toISOString();
};
const date = (label) => (v) => {
  if (v === undefined) return undefined;
  if (!isDate(v)) throw invalid(`${cap(label)} must be a date like 2026-05-01.`);
  return v;
};
const time = (label) => (v) => {
  if (v === undefined) return undefined;
  if (!isTime(v)) throw invalid(`${cap(label)} must be a time like 15:00.`);
  return v;
};
const idList = (label) => (v) => {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > 500 || v.some((x) => typeof x !== 'string' || !x || x.length > 64)) throw invalid(`${cap(label)} must be a list of ids.`);
  return [...new Set(v)];
};
const stringMap = (label, { maxKeys = 40, maxValue = 300 } = {}) => (v) => {
  if (v === undefined) return undefined;
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw invalid(`${cap(label)} must be a set of names and values.`);
  const entries = Object.entries(v);
  if (entries.length > maxKeys) throw invalid(`${cap(label)} can hold up to ${maxKeys} entries.`);
  const out = {};
  for (const [key, value] of entries) {
    const k = key.trim();
    if (!k || k.length > 60 || k === '__proto__') throw invalid(`${cap(label)} need names of 1 to 60 characters.`);
    if (value === null || value === '') continue; // an emptied entry is removed
    if (typeof value !== 'string' || value.length > maxValue) throw invalid(`${cap(label)} values must be text of up to ${maxValue} characters.`);
    out[k] = value.trim();
  }
  return out;
};

/** read(req.body, {name: str('a name')}, ['name']) keeps only known, validated fields. */
function read(body, spec, required = []) {
  if (body === undefined || body === null) body = {};
  if (typeof body !== 'object' || Array.isArray(body)) throw invalid('Send a JSON object.');
  const out = {};
  for (const [key, reader] of Object.entries(spec)) {
    const value = reader(Object.hasOwn(body, key) ? body[key] : undefined);
    if (value === undefined && required.includes(key)) reader(null), missing(key);
    if (value !== undefined) out[key] = value;
  }
  return out;
}
const missing = (key) => { throw invalid(`${cap(key.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`))} is required.`); };

module.exports = { read, str, oneOf, bool, int, email, dateTime, date, time, idList, stringMap };
