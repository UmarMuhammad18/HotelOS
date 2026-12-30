'use strict';
/** npm run reset-password -- name@example.com: gives one person a new temporary password and signs them out everywhere. */
const { createContext } = require('../context');
const { readArgs, cliConfig, run } = require('./common');
const { temporaryPassword } = require('../lib/ids');

run(async () => {
  const [email] = readArgs()._;
  if (!email) throw new Error('Add the email address: npm run reset-password -- name@example.com');
  const ctx = createContext(cliConfig());
  try {
    const user = ctx.db.get('SELECT * FROM users WHERE email = ?', email);
    if (!user) throw new Error(`Nobody signs in with ${email}.`);
    const password = temporaryPassword();
    await ctx.people.setPassword(user.id, password, true);
    ctx.log.audit({ kind: 'system', name: 'Command line', orgId: user.org_id }, 'password.reset', user.email);
    process.stdout.write(`New password for ${user.email}: ${password}\nThey are signed out everywhere and will be asked to change it.\n`);
  } finally { ctx.db.close(); }
});
