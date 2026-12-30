'use strict';
/** npm run leads: lists demo requests from the website. Add -- --csv for a file you can open in a spreadsheet. */
const { openDatabase } = require('../db');
const { readArgs, cliConfig, run } = require('./common');

// A cell that starts with = + - or @ would run as a formula in a spreadsheet, so it gets a leading apostrophe.
const cell = (v) => { const s = String(v ?? ''); const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
// Messages come from strangers: drop control characters so they cannot drive the terminal.
// eslint-disable-next-line no-control-regex
const plain = (v) => String(v).replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, '');

run(async () => {
  const { csv } = readArgs();
  const db = openDatabase(cliConfig().databaseFile);
  try {
    const rows = db.all('SELECT * FROM leads ORDER BY created_at DESC');
    if (csv) {
      process.stdout.write(`received,name,email,company,rooms,message\n${rows.map((r) => [r.created_at, r.name, r.email, r.company, r.rooms, r.message].map(cell).join(',')).join('\n')}\n`);
    } else if (!rows.length) process.stdout.write('No demo requests yet.\n');
    else for (const r of rows) process.stdout.write(`${r.created_at.slice(0, 16).replace('T', ' ')}  ${plain(r.name)} <${plain(r.email)}>, ${plain(r.company)}${r.rooms ? `, ${r.rooms} rooms` : ''}\n${r.message ? `    ${plain(r.message).replace(/\n/g, '\n    ')}\n` : ''}`);
  } finally { db.close(); }
});
