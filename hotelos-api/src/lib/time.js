'use strict';
/** Calendar helpers. Timestamps are ISO UTC strings, dates are YYYY-MM-DD in a property's timezone. */
const formats = new Map();
const partsFormat = (tz) => {
  let f = formats.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    formats.set(tz, f);
  }
  return f;
};
const validTimezone = (tz) => { try { new Intl.DateTimeFormat('en-GB', { timeZone: tz }); return true; } catch { return false; } };

function parts(when, tz) {
  const out = {};
  for (const p of partsFormat(tz).formatToParts(when instanceof Date ? when : new Date(when))) out[p.type] = p.value;
  return out;
}
const localDate = (when, tz) => { const p = parts(when, tz); return `${p.year}-${p.month}-${p.day}`; };
const localTime = (when, tz) => { const p = parts(when, tz); return `${p.hour}:${p.minute}`; };
const localHour = (when, tz) => { const p = parts(when, tz); return Number(p.hour) + Number(p.minute) / 60; };

const offsetMs = (ms, tz) => {
  const p = parts(new Date(ms), tz);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
};
/** The instant at which a wall clock in `tz` shows `time` on `date`. */
function zoned(date, time, tz) {
  const [h, m = 0] = time.split(':').map(Number);
  const wall = Date.parse(`${date}T00:00:00Z`) + (h * 60 + m) * 60_000;
  const first = wall - offsetMs(wall, tz);
  return new Date(wall - offsetMs(first, tz));
}

const DAY = 86_400_000;
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const longDay = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const weekdayName = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });

/** True when `time` (HH:MM) is inside a window that may cross midnight. */
const inWindow = (time, start, end) => (start === end ? false : start < end ? time >= start && time < end : time >= start || time < end);

const shiftAt = (when, tz) => { const h = localHour(when, tz); return h >= 6 && h < 14 ? 'morning' : h >= 14 && h < 22 ? 'afternoon' : 'night'; };
const iso = (d = new Date()) => (d instanceof Date ? d : new Date(d)).toISOString();
const plusMinutes = (when, m) => new Date(new Date(when).getTime() + m * 60_000).toISOString();

module.exports = { DAY, validTimezone, localDate, localTime, localHour, zoned, addDays, daysBetween, weekday, weekdayName, isDate, isTime, longDay, inWindow, shiftAt, iso, plusMinutes };
