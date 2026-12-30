/* Captures the screenshots used on the marketing site from a running demo, and writes public/shots/*.webp.
   Usage: node scripts/shots.mjs [baseUrl] [time]      default http://localhost:5173, now
   For a daytime picture at any hour, start the API with scripts/clock.cjs and give the same time here.
   Needs the API running with DEMO_MODE=true, plus Playwright and ImageMagick (`convert`) on this machine.
   If Playwright isn't installed here: NODE_PATH=/path/to/node_modules node scripts/shots.mjs */
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const base = (process.argv[2] ?? 'http://localhost:5173').replace(/\/$/, '');
const at = process.argv[3] ? new Date(process.argv[3]) : null;
const out = fileURLToPath(new URL('../public/shots/', import.meta.url));
const phone = { viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const desk = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 };
/** Without the menu, so the figures stay readable at half width. */
const main = { x: 236, y: 66, width: 1200, height: 750 };
const shots = [
  { name: 'guest', as: 'guest', path: '/stay', on: phone },
  { name: 'tasks', as: 'staff', path: '/app/tasks', on: phone, press: 'Assigned' },
  { name: 'rooms', as: 'manager', path: '/app/rooms', on: desk },
  { name: 'insights', as: 'manager', path: '/app/insights', on: desk, clip: main },
  { name: 'portfolio', as: 'admin', path: '/app/portfolio', on: desk, clip: main },
];

const tmp = mkdtempSync(join(tmpdir(), 'shots-'));
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  for (const s of shots) {
    const res = await fetch(`${base}/api/auth/demo`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ as: s.as }) });
    if (!res.ok) throw new Error(`Demo sign-in as ${s.as} failed (${res.status}). Is the API running with DEMO_MODE=true?`);
    const login = await res.json();
    const page = await browser.newPage({ ...s.on, colorScheme: 'light', reducedMotion: 'reduce', locale: 'en-GB', timezoneId: 'Europe/London' });
    if (at) await page.clock.setFixedTime(at);
    await page.addInitScript((session) => {
      localStorage.setItem('hotelos.session', JSON.stringify(session));
      localStorage.setItem('hotelos.theme', 'light');
    }, { ...login, propertyId: login.properties?.[0]?.id ?? null });
    await page.goto(base + s.path);
    await page.locator('h1').first().waitFor();
    await page.waitForFunction(() => !document.querySelector('.skeleton'));
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(600);
    if (s.press) { await page.getByRole('button', { name: s.press }).first().click(); await page.waitForTimeout(400); }
    const png = join(tmp, `${s.name}.png`);
    await page.screenshot({ path: png, clip: s.clip });
    execFileSync('convert', [png, '-quality', '80', '-define', 'webp:method=6', join(out, `${s.name}.webp`)]);
    console.log(`${s.name}.webp  ${new URL(page.url()).pathname}`);
    await page.close();
  }
} finally { await browser.close(); rmSync(tmp, { recursive: true, force: true }); }
