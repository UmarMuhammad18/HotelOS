/* Starts a program with its clock set to the time in CLOCK_AT, then ticking on as normal. Only for taking screenshots of the
   demo at a busy time of day, whatever time it is now:
   CLOCK_AT=2026-05-12T10:40:00+01:00 DEMO_MODE=true ... node -r ../hotelos-web/scripts/clock.cjs src/server.js   (run in hotelos-api, on a new database) */
const Real = Date;
const shift = Real.parse(process.env.CLOCK_AT) - Real.now();
if (Number.isNaN(shift)) throw new Error('Set CLOCK_AT to a date and time, such as 2026-05-12T10:40:00+01:00.');
globalThis.Date = class Date extends Real {
  constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift); }
  static now() { return Real.now() + shift; }
};
