'use strict';
/** npm run backup [-- file]: copies the live database safely while the API keeps running. */
const fs = require('node:fs');
const path = require('node:path');
const { openDatabase } = require('../db');
const { readArgs, cliConfig, run } = require('./common');

run(async () => {
  const { databaseFile } = cliConfig();
  if (!fs.existsSync(databaseFile)) throw new Error(`There is no database at ${databaseFile}.`);
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
  const target = path.resolve(process.env.INIT_CWD ?? process.cwd(), readArgs()._[0] ?? path.join(path.dirname(databaseFile), 'backups', `hotelos-${stamp}.db`));
  if (fs.existsSync(target)) throw new Error(`${target} already exists. Choose another name.`);
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  // The copy is taken as it is, before any schema update a newer version would make.
  const db = openDatabase(databaseFile, { upgrade: false });
  try { await db.backup(target); } finally { db.close(); }
  fs.chmodSync(target, 0o600); // it holds guest data
  const copy = openDatabase(target, { upgrade: false });
  const { integrity_check: result } = copy.get('PRAGMA integrity_check');
  copy.close();
  if (result !== 'ok') throw new Error(`The copy at ${target} failed its check: ${result}`);
  process.stdout.write(`Saved ${target} (${(fs.statSync(target).size / 1_048_576).toFixed(1)} MB). Checked and readable.\n`);
});
