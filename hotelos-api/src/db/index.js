'use strict';
/**
 * The only file that knows which SQLite driver is in use.
 * Everything else calls get / all / run / tx / afterCommit.
 */
const fs = require('node:fs');
const path = require('node:path');

// node:sqlite prints an "experimental" warning once per process. Hide that line and nothing else.
const emitWarning = process.emitWarning;
process.emitWarning = function quiet(warning, ...rest) {
  if (String(warning?.message ?? warning).startsWith('SQLite is an experimental')) return;
  emitWarning.call(process, warning, ...rest);
};
const { DatabaseSync, backup } = require('node:sqlite');

const migrations = require('./migrations');

function openDatabase(file, { upgrade = true } = {}) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA temp_store = MEMORY; PRAGMA secure_delete = ON;');

  const cache = new Map();
  const prepare = (sql) => {
    let st = cache.get(sql);
    if (!st) {
      st = raw.prepare(sql);
      if (cache.size > 500) cache.clear();
      cache.set(sql, st);
    }
    return st;
  };
  let depth = 0;
  let queue = [];

  const db = {
    get: (sql, ...params) => prepare(sql).get(...params),
    all: (sql, ...params) => prepare(sql).all(...params),
    run: (sql, ...params) => prepare(sql).run(...params),
    exec: (sql) => raw.exec(sql),

    insert(table, row) {
      const keys = Object.keys(row);
      return db.run(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...keys.map((k) => row[k]));
    },
    update(table, id, patch) {
      const keys = Object.keys(patch);
      if (!keys.length) return undefined;
      return db.run(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...keys.map((k) => patch[k]), id);
    },

    /** Runs fn in a transaction. Nested calls become savepoints. Never pass an async function. */
    tx(fn) {
      const outer = depth === 0;
      const name = `sp${depth}`;
      const mark = queue.length;
      raw.exec(outer ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${name}`);
      depth += 1;
      let result;
      try {
        result = fn();
        if (result instanceof Promise) throw new Error('db.tx needs a synchronous function');
        raw.exec(outer ? 'COMMIT' : `RELEASE ${name}`);
      } catch (err) {
        depth -= 1;
        queue.length = mark;
        try { raw.exec(outer ? 'ROLLBACK' : `ROLLBACK TO ${name}; RELEASE ${name}`); } catch { /* the engine already rolled back */ }
        throw err;
      }
      depth -= 1;
      if (outer) {
        const effects = queue;
        queue = [];
        for (const effect of effects) effect();
      }
      return result;
    },
    /** Runs fn, keeps its return value, throws away every write. */
    dryRun(fn) {
      const rollback = new Error('dry run');
      let result;
      try { db.tx(() => { result = fn(); throw rollback; }); } catch (err) { if (err !== rollback) throw err; }
      return result;
    },
    /** Side effects (sockets, push) wait until the data is really saved. */
    afterCommit(fn) { if (depth) queue.push(fn); else fn(); },

    backup: (target) => backup(raw, target),
    close() { cache.clear(); raw.close(); },
  };

  if (upgrade) migrate(db, raw);
  return db;
}

function migrate(db, raw) {
  const current = raw.prepare('PRAGMA user_version').get().user_version;
  if (current > migrations.length) {
    throw new Error(`This database was written by a newer HotelOS (schema ${current}, this build knows ${migrations.length}).`);
  }
  for (let i = current; i < migrations.length; i += 1) {
    db.tx(() => { raw.exec(migrations[i]); raw.exec(`PRAGMA user_version = ${i + 1}`); });
  }
}

module.exports = { openDatabase };
