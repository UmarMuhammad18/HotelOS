'use strict';
const crypto = require('node:crypto');
const readline = require('node:readline/promises');
const { loadConfig, loadEnvFile } = require('../config');

/** --name "Value" and --name=Value become { name: 'Value' }. */
function readArgs(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const m = argv[i].match(/^--([\w-]+)(?:=(.*))?$/s);
    if (!m) out._.push(argv[i]);
    else out[m[1]] = m[2] ?? (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? argv[++i] : 'true');
  }
  return out;
}
/** Command line tools only need the database, so a missing JWT_SECRET is not their problem. */
function cliConfig() {
  loadEnvFile();
  const env = { ...process.env };
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
  return { ...loadConfig(env), demoMode: false, simulation: false };
}
async function ask(question, fallback) {
  if (!process.stdin.isTTY) return fallback;
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  try { return (await rl.question(`${question}${fallback ? ` (${fallback})` : ''}: `)).trim() || fallback; } finally { rl.close(); }
}
const run = (main) => main().catch((err) => { process.stderr.write(`${err.message}\n`); process.exitCode = 1; });
module.exports = { readArgs, cliConfig, ask, run };
