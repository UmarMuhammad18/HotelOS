'use strict';
/** Users, properties and who may see what. */
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('node:crypto');
const P = require('./present');
const E = require('../lib/errors');
const { newId, temporaryPassword } = require('../lib/ids');
const { iso, addDays, zoned, shiftAt, DAY } = require('../lib/time');
const { ACTIVE } = require('../lib/enums');

const HASH_ROUNDS = 11;
const expired = () => E.unauthorised('Your session has ended. Sign in again.', 'session_expired');

module.exports = (ctx) => {
  const { db, config } = ctx;
  // Compared against when an email is unknown, so timing does not reveal which accounts exist.
  const decoyHash = bcrypt.hashSync(crypto.randomBytes(12).toString('hex'), config.isTest ? 4 : HASH_ROUNDS);
  const hash = (password) => bcrypt.hash(password, config.isTest ? 4 : HASH_ROUNDS);

  function checkNewPassword(password, email = '') {
    if (typeof password !== 'string' || password.length < 10) throw E.invalid('Choose a password with at least 10 characters.', 'weak_password');
    if (Buffer.byteLength(password) > 72) throw E.invalid('Choose a password of 72 characters or fewer.', 'weak_password');
    if (/^(.)\1+$/.test(password) || (email && password.toLowerCase().includes(email.split('@')[0].toLowerCase()) && email.split('@')[0].length > 3)) {
      throw E.invalid('Choose a password that is harder to guess. Avoid your name and repeated characters.', 'weak_password');
    }
  }

  const getProperty = (id) => { const r = db.get(`${P.PROPERTY_SQL} WHERE p.id = ?`, id); return r ? P.property(r) : null; };
  const propertyRowsFor = (user) => (user.role === 'admin'
    ? db.all(`${P.PROPERTY_SQL} WHERE p.org_id = ? ORDER BY p.position, p.name`, user.org_id)
    : db.all(`${P.PROPERTY_SQL} JOIN user_properties up ON up.property_id = p.id WHERE up.user_id = ? ORDER BY p.position, p.name`, user.id));
  const propertiesFor = (user) => propertyRowsFor(user).map(P.property);

  const present = (u) => ({
    id: u.id, name: u.name, email: u.email, role: u.role, department: u.department, propertyIds: propertyRowsFor(u).map((p) => p.id),
    mustChangePassword: !!u.must_change_password,
  });
  const presentMember = (u) => ({ ...present(u), active: !!u.active, lastSeenAt: u.last_seen_at });
  const presentGuest = (g) => ({ id: g.id, name: `${g.first_name} ${g.last_name}`, email: g.email, role: 'guest', department: null, propertyIds: [g.property_id], mustChangePassword: false });

  /** Demo accounts have public passwords and anyone can add people there, so none of them work once demo mode is off. */
  const usable = (u) => !!u && !!u.active && (config.demoMode || (!u.demo_login && !db.get('SELECT demo FROM organisations WHERE id = ?', u.org_id).demo));

  function issueStaffToken(user) {
    return jwt.sign({ kind: 'staff', tv: user.token_version, sid: crypto.randomBytes(9).toString('base64url') }, config.jwtSecret, {
      subject: user.id, expiresIn: `${config.sessionHours}h`, algorithm: 'HS256',
    });
  }
  /** Guest access closes at the end of the day after checkout. */
  function guestAccessEnds(stayRow, property) { return zoned(addDays(stayRow.check_out, 2), '00:00', property.timezone).getTime(); }
  function issueGuestToken(stayRow, property) {
    const seconds = Math.floor((guestAccessEnds(stayRow, property) - Date.now()) / 1000);
    if (seconds <= 0) throw E.unauthorised('This stay has ended, so its guest page is closed. Contact the hotel if you need a copy of your bill.', 'stay_ended');
    return jwt.sign({ kind: 'guest', sid: crypto.randomBytes(9).toString('base64url') }, config.jwtSecret, { subject: stayRow.id, expiresIn: Math.min(seconds, 60 * 86_400), algorithm: 'HS256' });
  }

  /** Turns a token into a live principal, re-checking the account on every request. */
  function authenticate(token) {
    let claims;
    try { claims = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }); } catch { throw expired(); }
    if (claims.kind === 'staff') {
      const user = db.get('SELECT * FROM users WHERE id = ?', claims.sub);
      if (!usable(user)) throw expired();
      if (claims.tv !== user.token_version && !(user.kept_session && claims.sid === user.kept_session)) throw expired();
      if (!user.last_seen_at || Date.now() - Date.parse(user.last_seen_at) > 60_000) {
        user.last_seen_at = iso();
        db.run('UPDATE users SET last_seen_at = ? WHERE id = ?', user.last_seen_at, user.id);
      }
      return { kind: 'staff', role: user.role, user, sid: claims.sid, key: user.demo_login ? `u:${user.id}:${claims.sid}` : `u:${user.id}`, actor: { kind: 'staff', id: user.id, name: user.name, orgId: user.org_id } };
    }
    if (claims.kind === 'guest') {
      const stay = db.get(`${P.STAY_SQL} WHERE s.id = ?`, claims.sub);
      if (!stay || stay.status === 'cancelled') throw expired();
      const guest = db.get('SELECT * FROM guests WHERE id = ?', stay.guest_id);
      const property = getProperty(stay.property_id);
      if (guest.anonymised_at || Date.now() > guestAccessEnds(stay, property) || !demoOk(property.id)) throw expired();
      return { kind: 'guest', role: 'guest', stay, guest, property, key: config.demoMode && isDemo(property.id) ? `g:${stay.id}:${claims.sid}` : `g:${stay.id}`, actor: { kind: 'guest', id: guest.id, name: `${guest.first_name} ${guest.last_name}`, stayId: stay.id } };
    }
    throw expired();
  }
  const isDemo = (propertyId) => !!db.get('SELECT o.demo FROM properties p JOIN organisations o ON o.id = p.org_id WHERE p.id = ?', propertyId).demo;
  const demoOk = (propertyId) => config.demoMode || !isDemo(propertyId);

  async function login(email, password) {
    const user = db.get('SELECT * FROM users WHERE email = ?', email);
    const ok = await bcrypt.compare(password, user && user.password_hash.startsWith('$2') ? user.password_hash : decoyHash);
    return ok && usable(user) ? user : null;
  }
  const staffSession = (user) => ({ token: issueStaffToken(user), user: present(user), properties: propertiesFor(user) });

  const plain = (s) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
  function findStay(bookingRef, lastName) {
    const rows = db.all(`${P.STAY_SQL} JOIN guests g ON g.id = s.guest_id WHERE s.booking_ref = ? AND s.status != 'cancelled' AND g.anonymised_at IS NULL
      ORDER BY CASE s.status WHEN 'in_house' THEN 0 WHEN 'booked' THEN 1 ELSE 2 END, s.check_in DESC`, bookingRef);
    const found = rows.filter((s) => plain(db.get('SELECT last_name FROM guests WHERE id = ?', s.guest_id).last_name) === plain(lastName) && demoOk(s.property_id));
    // Hotels number their bookings separately, so two may share a reference. Never guess which guest this is.
    const open = found.filter((s) => guestAccessEnds(s, getProperty(s.property_id)) > Date.now());
    if (open.length > 1) throw E.conflict('booking_not_unique', 'More than one hotel uses this booking reference, so we cannot tell which stay is yours. Ask the front desk for help.');
    return open[0] ?? found[0] ?? null;
  }
  function guestSession(stayRow) {
    const property = getProperty(stayRow.property_id);
    const guest = db.get('SELECT * FROM guests WHERE id = ?', stayRow.guest_id);
    return { token: issueGuestToken(stayRow, property), user: presentGuest(guest), stay: P.stay(stayRow), properties: [property] };
  }

  async function changePassword(principal, currentPassword, newPassword) {
    const { user } = principal;
    if (user.demo_login) throw E.forbidden('The demo accounts keep their passwords so everyone can use them.', 'demo_account');
    if (!(await bcrypt.compare(currentPassword, user.password_hash))) throw E.badRequest('Your current password is not right.', 'wrong_password');
    checkNewPassword(newPassword, user.email);
    if (currentPassword === newPassword) throw E.invalid('Choose a password you have not just been using.', 'same_password');
    const password_hash = await hash(newPassword);
    // Every other device is signed out. The one that made the change keeps working.
    // If an admin reset or turned off the account in the meantime, theirs stands.
    const { changes } = db.run('UPDATE users SET password_hash = ?, must_change_password = 0, token_version = token_version + 1, kept_session = ? WHERE id = ? AND active = 1 AND password_hash = ?', password_hash, principal.sid, user.id, user.password_hash);
    if (!changes) throw expired();
    ctx.hub.closeUser(user.id, principal.sid);
    ctx.log.audit(principal.actor, 'password.changed', user.email);
  }

  const onShift = (u, property) => (u.shift ? u.shift === shiftAt(new Date(), property.timezone) : false) || (!!u.last_seen_at && Date.now() - Date.parse(u.last_seen_at) < 30 * 60_000);
  const PEOPLE_AT = `SELECT u.* FROM users u JOIN properties p ON p.id = ?1 AND p.org_id = u.org_id
    WHERE u.active = 1 AND (u.role = 'admin' OR EXISTS (SELECT 1 FROM user_properties up WHERE up.user_id = u.id AND up.property_id = ?1))`;
  const usersAt = (propertyId) => db.all(PEOPLE_AT, propertyId);
  const memberAt = (propertyId, userId) => db.get(`${PEOPLE_AT} AND u.id = ?2`, propertyId, userId);

  function staffAt(property) {
    const counts = new Map(db.all(`SELECT assignee_id, COUNT(*) AS n FROM tasks WHERE property_id = ? AND assignee_id IS NOT NULL AND status IN ${ACTIVE} GROUP BY assignee_id`, property.id).map((r) => [r.assignee_id, r.n]));
    return usersAt(property.id)
      .map((u) => ({ id: u.id, name: u.name, department: u.department, role: u.role, openTasks: counts.get(u.id) ?? 0, onShift: onShift(u, property) }))
      .sort((a, b) => b.onShift - a.onShift || a.name.localeCompare(b.name));
  }

  function team(viewer) {
    const rows = viewer.role === 'admin'
      ? db.all('SELECT * FROM users WHERE org_id = ? ORDER BY active DESC, name', viewer.org_id)
      : db.all(`SELECT DISTINCT u.* FROM users u JOIN user_properties up ON up.user_id = u.id
          WHERE u.org_id = ? AND up.property_id IN (SELECT property_id FROM user_properties WHERE user_id = ?) ORDER BY u.active DESC, u.name`, viewer.org_id, viewer.id);
    return rows.map(presentMember);
  }

  function checkAssignment(orgId, role, department, propertyIds) {
    if (role === 'staff' && !department) throw E.invalid('Choose a department for this person.');
    if (role !== 'admin' && !propertyIds.length) throw E.invalid('Choose at least one hotel for this person.');
    for (const id of propertyIds) if (!db.get('SELECT 1 FROM properties WHERE id = ? AND org_id = ?', id, orgId)) throw E.invalid('One of those hotels is not in your organisation.');
  }
  const setProperties = (userId, ids) => {
    db.run('DELETE FROM user_properties WHERE user_id = ?', userId);
    for (const id of ids) db.insert('user_properties', { user_id: userId, property_id: id });
  };

  async function createMember(orgId, input, actor) {
    const { name, email, role, department = null, propertyIds = [] } = input;
    checkAssignment(orgId, role, department, propertyIds);
    const password = temporaryPassword();
    const password_hash = await hash(password);
    if (db.get('SELECT 1 FROM users WHERE email = ?', email)) throw E.conflict('email_taken', 'Someone already signs in with that email address.');
    const id = newId('usr');
    db.tx(() => {
      db.insert('users', { id, org_id: orgId, name, email, password_hash, role, department, must_change_password: 1, created_at: iso() });
      setProperties(id, propertyIds);
      ctx.log.audit(actor, 'team.added', email, `Role: ${role}`);
    });
    return { member: presentMember(db.get('SELECT * FROM users WHERE id = ?', id)), temporaryPassword: password };
  }

  function updateMember(admin, id, patch, actor) {
    const user = db.get('SELECT * FROM users WHERE id = ? AND org_id = ?', id, admin.org_id);
    if (!user) throw E.notFound('That person');
    if (user.demo_login) throw E.forbidden('The shared demo accounts cannot be changed. Try it on another person.', 'demo_account');
    const role = patch.role ?? user.role;
    const active = patch.active ?? !!user.active;
    const department = patch.department === undefined ? user.department : patch.department;
    const propertyIds = patch.propertyIds ?? db.all('SELECT property_id FROM user_properties WHERE user_id = ?', id).map((r) => r.property_id);
    if (id === admin.id && (role !== 'admin' || !active)) throw E.conflict('own_account', 'You cannot remove your own admin access. Ask another admin.');
    if (user.role === 'admin' && user.active && (role !== 'admin' || !active)
      && !db.get("SELECT 1 FROM users WHERE org_id = ? AND role = 'admin' AND active = 1 AND id != ?", admin.org_id, id)) {
      throw E.conflict('last_admin', 'This is the only admin. Make someone else an admin first.');
    }
    checkAssignment(admin.org_id, role, department, propertyIds);
    db.tx(() => {
      const revoke = !active && user.active;
      db.run('UPDATE users SET role = ?, department = ?, active = ?, token_version = token_version + ?, kept_session = CASE WHEN ? THEN NULL ELSE kept_session END WHERE id = ?',
        role, department, active ? 1 : 0, revoke ? 1 : 0, revoke ? 1 : 0, id);
      if (patch.propertyIds) setProperties(id, propertyIds);
      if (!active) {
        db.run('DELETE FROM push_tokens WHERE user_id = ?', id);
        // Their unfinished work goes back to the department.
        db.run("UPDATE tasks SET assignee_id = NULL, status = 'open', started_at = NULL WHERE assignee_id = ? AND status IN ('assigned','in_progress')", id);
      }
      ctx.log.audit(actor, !active && user.active ? 'team.deactivated' : 'team.updated', user.email, Object.keys(patch).length ? `Changed: ${Object.keys(patch).map((k) => ({ propertyIds: 'hotels' }[k] ?? k)).join(', ')}` : null);
    });
    ctx.hub.closeUser(id); // sockets reconnect with the new access
    return presentMember(db.get('SELECT * FROM users WHERE id = ?', id));
  }

  /** For someone who is locked out: a new temporary password, and every session they had ends. */
  async function resetPassword(admin, id, actor) {
    const user = db.get('SELECT * FROM users WHERE id = ? AND org_id = ?', id, admin.org_id);
    if (!user) throw E.notFound('That person');
    if (id === admin.id) throw E.conflict('own_account', 'Change your own password from your account menu instead.');
    if (user.demo_login) throw E.forbidden('The shared demo accounts cannot be changed. Try it on another person.', 'demo_account');
    if (!user.active) throw E.conflict('inactive', 'This account is turned off. Turn it back on first.');
    const password = temporaryPassword();
    await setPassword(id, password, true);
    ctx.log.audit(actor, 'password.reset', user.email);
    return { temporaryPassword: password };
  }

  async function setPassword(userId, password, mustChange) {
    db.run('UPDATE users SET password_hash = ?, must_change_password = ?, token_version = token_version + 1, kept_session = NULL WHERE id = ?', await hash(password), mustChange ? 1 : 0, userId);
    db.run('DELETE FROM push_tokens WHERE user_id = ?', userId); // a lost phone must stop showing guest names
    ctx.hub.closeUser(userId);
  }

  return {
    getProperty, propertiesFor, present, presentMember, presentGuest, authenticate, login, staffSession, findStay, guestSession, changePassword, checkNewPassword,
    onShift, usersAt, memberAt, staffAt, team, createMember, updateMember, resetPassword, setPassword, setProperties, hash, demoOk, DAY,
  };
};
