/* One shift, five people, real API: does what one person does reach everyone else?
   A guest reports a fault on a phone, the team sees it live, finishes it and replies; an emergency reaches everybody;
   the front desk takes payment and checks the guest out; housekeeping gets the turnover; the other hotel sees none of it.

   Usage: node e2e/story.mjs [baseUrl]      default http://localhost:8080
   Needs a built web app served by an API running with DEMO_MODE=true. It RESETS that demo's data before and after.
   Playwright is not a dependency of this package. Install it outside the repo and point NODE_PATH at it:
     npm i --prefix /tmp/pw playwright && npx --prefix /tmp/pw playwright install chromium
     NODE_PATH=/tmp/pw/node_modules node e2e/story.mjs */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
const base = (process.argv[2] ?? 'http://localhost:8080').replace(/\/$/, '');
async function call(path, { token, body, method } = {}) {
  const res = await fetch(`${base}/api${path}`, { method: method ?? (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) });
  const data = res.status === 204 ? null : await res.json();
  if (!res.ok) throw new Error(`${path} answered ${res.status}: ${data?.error?.message}`);
  return data;
}
const demo = (as) => call('/auth/demo', { body: { as } });
const browser = await chromium.launch();
const problems = [];
async function open(name, login, path, propertyId, size = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ viewport: size, locale: 'en-GB', timezoneId: 'Europe/London', reducedMotion: 'reduce' });
  await context.addInitScript((s) => { if (!localStorage.getItem('hotelos.session')) localStorage.setItem('hotelos.session', JSON.stringify(s)); }, { ...login, properties: login.properties ?? [], propertyId });
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('/check-out')) problems.push(`${name}: ${r.status()} ${r.url()}`); });
  await page.goto(base + path);
  await page.locator('h1').first().waitFor();
  return page;
}
const step = (text) => console.log(`ok  ${text}`);
const phone = { width: 390, height: 800 };
const until = async (what, test) => { for (let i = 0; i < 40; i++) { if (await test()) return; await new Promise((r) => { setTimeout(r, 250); }); } throw new Error(`Timed out: ${what}`); };

try {
  await call('/demo/reset', { token: (await demo('admin')).token, method: 'POST' });
  const admin = await demo('admin');
  const quiet = (running) => call('/demo/simulation', { token: admin.token, body: { running } });
  await quiet(false);
  const [london, bath] = admin.properties;
  const added = await call('/team', { token: admin.token, body: { name: 'Robin Vale', email: 'robin.vale@aldermoor.example', role: 'staff', department: 'front_desk', propertyIds: [london.id] } });
  const temporary = await call('/auth/login', { body: { email: 'robin.vale@aldermoor.example', password: added.temporaryPassword } });

  // A new starter has to choose a password before anything else opens.
  const desk = await open('front desk', temporary, '/app/guests', london.id);
  await desk.getByRole('heading', { name: 'Choose your own password' }).waitFor();
  const chosen = `story-${Date.now()}-pass`;
  await desk.getByLabel('Temporary password').fill(added.temporaryPassword);
  await desk.getByLabel('New password', { exact: true }).fill(chosen);
  await desk.getByLabel('New password again').fill(chosen);
  await desk.getByRole('button', { name: 'Change password' }).click();
  await desk.getByRole('heading', { name: 'Guests', level: 1 }).waitFor();
  step('a new starter replaces the temporary password and lands on the page they asked for');

  const manager = await demo('manager');
  const boss = await open('manager', manager, '/app/tasks', london.id);
  const housekeeper = await open('housekeeper', await demo('staff'), '/app', london.id, phone);
  const other = await open('second hotel', admin, '/app/tasks', bath.id);
  const guest = await open('guest', await demo('guest'), '/stay', null, phone);
  const before = await call('/insights?days=7', { token: manager.token });

  await guest.getByRole('link', { name: 'Something is broken' }).click();
  await guest.getByLabel('What is wrong, and where?').fill('The shower drips all night, please could someone look');
  await guest.getByRole('button', { name: 'Send request' }).click();
  const [job] = (await call('/tasks?q=drips', { token: manager.token }));
  assert.equal(job.department, 'maintenance');
  const card = boss.locator('.card', { hasText: 'James Harrington' }).filter({ hasText: job.title });
  await card.waitFor();
  step('a fault reported on a phone appears on the manager\'s board without a refresh');

  await card.getByRole('button', { name: 'Take it' }).click();
  await guest.getByText('A member of the team will be with you.').first().waitFor();
  await card.getByRole('button', { name: 'Start' }).click();
  await guest.getByText('We are working on this now.').waitFor();
  await card.getByRole('button', { name: 'Mark done' }).click();
  await guest.getByRole('heading', { name: 'Earlier' }).waitFor();
  await until('the finished request to move', async () => !(await guest.getByText('We are working on this now.').count()));
  step('the guest sees it picked up, under way and done');

  await desk.goto(`${base}/app/inbox/${(await call('/guests?q=Harrington', { token: manager.token }))[0].stay.id}`);
  await desk.getByLabel('Reply to James Harrington').fill('All fixed, sleep well.');
  await desk.getByRole('button', { name: 'Send reply' }).click();
  await guest.getByRole('link', { name: /^Messages/ }).click();
  await guest.getByText('All fixed, sleep well.').waitFor();
  step('the front desk reply reaches the guest');

  const after = await call('/insights?days=7', { token: manager.token });
  assert.equal(after.tasksDone, before.tasksDone + 1);
  step('the manager\'s insights count it');

  await housekeeper.getByRole('button', { name: 'More' }).click();
  await housekeeper.getByRole('button', { name: 'Report emergency' }).click();
  await housekeeper.getByLabel('What is happening').fill('Smoke in the third floor corridor');
  await housekeeper.getByRole('button', { name: 'Alert security now' }).click();
  await Promise.all([boss, desk].map((p) => p.locator('.alarm').waitFor()));
  assert.equal(await other.locator('.alarm').count(), 0);
  await other.reload(); await other.locator('h1').waitFor();
  assert.equal(await other.getByText('James Harrington').count(), 0);
  step('an emergency reaches the whole hotel, and nothing reaches the other one');

  await desk.goto(`${base}/app/guests?q=Harrington`);
  await desk.getByRole('button', { name: 'Check out' }).click();
  await desk.getByRole('dialog').getByRole('button', { name: 'Check out' }).click(); // leaving early: this works out the shorter bill
  const pay = desk.getByRole('button', { name: /^Record £/ });
  await pay.waitFor();
  const amount = (await pay.innerText()).replace('Record ', '');
  await guest.getByRole('link', { name: 'Bill' }).click();
  await guest.locator('.g-total__sum', { hasText: amount }).waitFor();
  await pay.click();
  await desk.getByText('The bill is settled.').waitFor();
  await desk.getByRole('dialog').getByRole('button', { name: 'Check out' }).click();
  await desk.getByRole('dialog').waitFor({ state: 'hidden' });
  step(`the desk and the guest see the same amount (${amount}); paid, then checked out without forcing`);

  await housekeeper.goto(`${base}/app/tasks`);
  await housekeeper.getByText(`Turn over room ${job.roomNumber}`).waitFor();
  step('housekeeping gets the turnover');
  assert.deepEqual(problems, []);
  console.log('\nThe whole story works.');
} finally {
  await browser.close();
  await call('/demo/reset', { token: (await demo('admin')).token, method: 'POST' }).catch(() => {});
}
