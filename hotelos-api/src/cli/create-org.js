'use strict';
/** npm run create-org: makes a real organisation, its first hotel and its first admin. */
const { createContext } = require('../context');
const { readArgs, cliConfig, ask, run } = require('./common');
const { newId } = require('../lib/ids');
const { iso, validTimezone } = require('../lib/time');
const { read, str, email } = require('../lib/validate');

async function createOrg(ctx, input) {
  const b = read(input, { org: str('the organisation name', { max: 120 }), property: str('the first hotel name', { max: 120 }), city: str('the city', { max: 80 }), currency: str('the currency', { max: 3, min: 3 }), timezone: str('the timezone', { max: 60 }), adminName: str("the admin's name", { max: 120 }), adminEmail: email("the admin's email") }, ['org', 'property', 'city', 'currency', 'timezone', 'adminName', 'adminEmail']);
  const currency = b.currency.toUpperCase();
  let digits;
  try { digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits; } catch { throw new Error(`"${b.currency}" is not a currency code. Use one like GBP or EUR.`); }
  if (!Intl.supportedValuesOf('currency').includes(currency)) throw new Error(`"${b.currency}" is not a currency code. Use one like GBP or EUR.`);
  if (digits !== 2) throw new Error(`${currency} does not use two decimal places, which HotelOS does not support yet.`);
  if (!validTimezone(b.timezone)) throw new Error(`"${b.timezone}" is not a timezone. Use one like Europe/London.`);
  if (ctx.db.get('SELECT 1 FROM users WHERE email = ?', b.adminEmail)) throw new Error('Someone already signs in with that email address.');
  const orgId = newId('org'); const propertyId = newId('prp'); const now = iso();
  ctx.db.tx(() => {
    ctx.db.insert('organisations', { id: orgId, name: b.org, created_at: now });
    ctx.db.insert('properties', { id: propertyId, org_id: orgId, name: b.property, city: b.city, currency, timezone: b.timezone, created_at: now });
  });
  try {
    const { member, temporaryPassword } = await ctx.people.createMember(orgId, { name: b.adminName, email: b.adminEmail, role: 'admin' }, { kind: 'system', name: 'Setup', orgId });
    return { orgId, propertyId, email: member.email, temporaryPassword };
  } catch (err) { ctx.db.run('DELETE FROM organisations WHERE id = ?', orgId); throw err; }
}

async function main() {
  const a = readArgs();
  if (a.help) { process.stdout.write('npm run create-org -- --org "Example Hotels" --property "Example London" --city London --currency GBP --timezone Europe/London --admin-name "Ana Reed" --admin-email ana@example.com\n'); return; }
  const input = {
    org: a.org ?? await ask('Organisation name'), property: a.property ?? await ask('First hotel name'), city: a.city ?? await ask('City'), currency: a.currency ?? await ask('Currency', 'GBP'),
    timezone: a.timezone ?? await ask('Timezone', 'Europe/London'), adminName: a['admin-name'] ?? await ask("Admin's name"), adminEmail: a['admin-email'] ?? await ask("Admin's email"),
  };
  const ctx = createContext(cliConfig());
  try {
    const made = await createOrg(ctx, input);
    process.stdout.write(`\nCreated ${input.org} with ${input.property}.\n\nSign in as:  ${made.email}\nPassword:    ${made.temporaryPassword}\n\nThis password is shown once. Change it after signing in, then import your rooms under Settings.\n`);
  } finally { ctx.db.close(); }
}
if (require.main === module) run(main);
module.exports = { createOrg };
