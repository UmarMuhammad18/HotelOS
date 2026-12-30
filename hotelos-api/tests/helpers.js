'use strict';
const { once } = require('node:events');
const { WebSocket } = require('ws');
const { loadConfig } = require('../src/config');
const { createServer } = require('../src/server');

/** A real server on a free port with an in-memory database. */
async function boot(env = {}, overrides = {}, tweak = {}) {
  const config = { ...loadConfig({ NODE_ENV: 'test', DEMO_MODE: 'true', DATABASE_FILE: ':memory:', WEB_DIST: '/nonexistent', ...env }), rateLimits: false, demoHistoryDays: 40, ...tweak };
  const app = createServer(config, overrides);
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const request = async (method, path, { token, body, headers = {}, raw } = {}) => {
    const res = await fetch(base + path, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
    const text = await res.text();
    let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  };
  const as = async (who) => (await request('POST', '/api/auth/demo', { body: { as: who } })).data;
  /** client(token) -> { get, post, patch, put, del } that return { status, data } */
  const client = (token) => ({
    token, get: (p) => request('GET', `/api${p}`, { token }), post: (p, body = {}) => request('POST', `/api${p}`, { token, body }), patch: (p, body) => request('PATCH', `/api${p}`, { token, body }), del: (p, body) => request('DELETE', `/api${p}`, { token, body }),
  });
  /** Opens a socket, signs in, and collects events. */
  async function socket(token, propertyId, first) {
    const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`);
    const events = []; const s = { ws, events, closed: once(ws, 'close').then(([code]) => code) };
    ws.on('message', (m) => events.push(JSON.parse(m)));
    s.waitFor = async (match, ms = 1500) => { const until = Date.now() + ms; while (Date.now() < until) { const hit = events.find(match); if (hit) return hit; await new Promise((r) => setTimeout(r, 5)); } return null; };
    await once(ws, 'open');
    ws.send(JSON.stringify(first ?? { type: 'auth', token, propertyId }));
    return s;
  }
  return { ...app, base, request, as, client, socket };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Guests who have left and have nothing booked, so their data may be erased. */
const departedGuests = (ctx) => ctx.db.all("SELECT g.id FROM guests g WHERE g.property_id = 'prp_london' AND NOT EXISTS (SELECT 1 FROM stays s WHERE s.guest_id = g.id AND s.status IN ('in_house','booked')) AND (SELECT COUNT(*) FROM stays s WHERE s.guest_id = g.id) = 1 LIMIT 20").map((g) => g.id);
module.exports = { boot, sleep, departedGuests };
