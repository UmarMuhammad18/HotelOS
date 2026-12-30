'use strict';
/** Live sockets. Staff sockets hear one property, guest sockets hear their own stay. */
const { WebSocketServer } = require('ws');

const AUTH_MS = 5000;
const PING_MS = 30_000;
const MAX_SOCKETS_PER_PRINCIPAL = 20;

module.exports = (ctx) => {
  const clients = new Map(); // ws -> { principal, propertyId, token }
  let wss = null;
  let timer = null;

  const send = (ws, event) => { if (ws.readyState === ws.OPEN && ws.bufferedAmount < 4_000_000) ws.send(event); };
  const each = (match, event) => {
    let data = null;
    for (const [ws, c] of clients) if (match(c)) send(ws, data ??= JSON.stringify(event));
  };

  function admit(ws, frame) {
    let message;
    try { message = JSON.parse(frame); } catch { return ws.close(4401, 'Send an auth frame first'); }
    if (message?.type !== 'auth' || typeof message.token !== 'string') return ws.close(4401, 'Send an auth frame first');
    let principal;
    try { principal = ctx.people.authenticate(message.token); } catch { return ws.close(4401, 'Sign in again'); }
    if (principal.user?.must_change_password) return ws.close(4403, 'Choose a new password first');
    let propertyId;
    if (principal.kind === 'guest') propertyId = principal.property.id;
    else {
      const allowed = ctx.people.propertiesFor(principal.user).map((p) => p.id);
      propertyId = message.propertyId ?? allowed[0];
      if (!allowed.includes(propertyId)) return ws.close(4403, 'No access to that hotel');
    }
    if ([...clients.values()].filter((c) => c.principal.key === principal.key).length >= MAX_SOCKETS_PER_PRINCIPAL) return ws.close(4429, 'Too many connections');
    clients.set(ws, { principal, propertyId, token: message.token });
    send(ws, JSON.stringify({ type: 'ready' }));
    return undefined;
  }

  function attach(server) {
    wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
    wss.on('connection', (ws) => {
      ws.alive = true;
      const deadline = setTimeout(() => ws.close(4401, 'Sign in took too long'), AUTH_MS);
      ws.on('pong', () => { ws.alive = true; });
      ws.on('message', (data) => {
        if (clients.has(ws)) return; // the socket only listens after sign-in
        clearTimeout(deadline);
        admit(ws, data.toString());
      });
      ws.on('close', () => { clearTimeout(deadline); clients.delete(ws); });
      ws.on('error', () => ws.terminate());
    });
    timer = setInterval(() => {
      for (const ws of wss.clients) {
        if (!ws.alive) { ws.terminate(); continue; }
        ws.alive = false;
        ws.ping();
        const c = clients.get(ws);
        // Access may have changed since the socket opened.
        if (c) try { ctx.people.authenticate(c.token); } catch { ws.close(4401, 'Sign in again'); }
      }
    }, PING_MS);
    timer.unref();
  }

  const closeWhere = (match) => { for (const [ws, c] of clients) if (match(c)) { clients.delete(ws); ws.close(4401, 'Sign in again'); } };
  return {
    attach,
    staff: (propertyId, event) => each((c) => c.principal.kind === 'staff' && c.propertyId === propertyId, event),
    user: (userId, propertyId, event) => each((c) => c.principal.kind === 'staff' && c.principal.user.id === userId && c.propertyId === propertyId, event),
    guest: (stayId, event) => each((c) => c.principal.kind === 'guest' && c.principal.stay.id === stayId, event),
    closeUser: (userId, exceptSid) => closeWhere((c) => c.principal.kind === 'staff' && c.principal.user.id === userId && (!exceptSid || c.principal.sid !== exceptSid)),
    closeStay: (stayId) => closeWhere((c) => c.principal.kind === 'guest' && c.principal.stay.id === stayId),
    /** Asks every client to reconnect and load again, after the data underneath has been replaced. */
    restart: () => { for (const [ws] of clients) ws.close(1012, 'Data was reloaded'); clients.clear(); },
    close() { clearInterval(timer); for (const ws of wss?.clients ?? []) ws.terminate(); wss?.close(); },
    get size() { return clients.size; },
  };
};
