'use strict';
const crypto = require('node:crypto');
const { HttpError } = require('./http.js');

const HOUR = 60 * 60 * 1000;
const SESSION_TTL_MS = 12 * HOUR;
const SIGNUP_TTL_MS = 24 * HOUR;
// Password guessing: after MAX_LOGIN_FAILURES attempts on one address without a success, the address is locked.
const MAX_LOGIN_FAILURES = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const TOKEN = /^[A-Za-z0-9_-]{32,128}$/;
const EMAIL = /^[^\s@]+@[^\s@]+$/;

const normalizeEmail = (email) => email.trim().toLowerCase();
// Tokens are stored only as their SHA-256, so a copy of the store does not hold usable sessions or links.
const digest = (token) => crypto.createHash('sha256').update(token).digest('base64url');
const newToken = () => crypto.randomBytes(32).toString('base64url');

const publicUser = (user) => ({ id: user.id, email: user.email, role: user.role });
const publicWorkspace = (workspace) => ({ id: workspace.id, name: workspace.name });

function requireEmail(value) {
  if (typeof value !== 'string' || value.length > 254 || !EMAIL.test(value.trim())) throw new HttpError(400, 'a valid e-mail address is required');
  return normalizeEmail(value);
}

function requirePassword(value) {
  if (typeof value !== 'string' || value.length < 10 || value.length > 200) throw new HttpError(400, 'the password must have 10 to 200 characters');
  return value;
}

function createAccounts({ store, clock, passwords, mailer, config }) {
  const publicUrl = String(config.publicUrl ?? '').replace(/\/+$/, '');
  let dummyHash = null; // verified against for unknown addresses, so a failed login costs the same either way
  const findUser = (email) => store.findOne('users', (u) => u.email === email);

  // Counts the attempt before the password is checked, so parallel guesses cannot slip past the limit.
  // Returns the milliseconds left on a lock, or 0 when the attempt may go ahead.
  function beginLogin(email, now) {
    const id = digest(`login:${email}`);
    const entry = store.get('loginAttempts', id);
    if (entry && entry.lockedUntil > now) return entry.lockedUntil - now;
    const fresh = !entry || entry.lockedUntil || now - entry.since >= LOGIN_WINDOW_MS;
    const failures = (fresh ? 0 : entry.failures) + 1;
    const record = { failures, since: fresh ? now : entry.since, lockedUntil: failures >= MAX_LOGIN_FAILURES ? now + LOGIN_WINDOW_MS : 0 };
    if (entry) store.update('loginAttempts', id, record);
    else store.insert('loginAttempts', { id, ...record });
    return 0;
  }

  return {
    publicUser,

    async signup(body) {
      const email = requireEmail(body.email);
      const password = requirePassword(body.password);
      const name = typeof body.workspace === 'string' ? body.workspace.trim() : '';
      if (name.length < 1 || name.length > 80) throw new HttpError(400, 'the workspace name must have 1 to 80 characters');
      // Hash in every case, so the answer takes as long for a known address as for a new one.
      const passwordHash = await passwords.hash(password);
      if (findUser(email)) {
        await mailer.send({
          to: email,
          subject: 'Someone tried to sign up with your address',
          text: 'Someone tried to create a Team Notes account with your address. If it was you, just log in.\n',
        });
        return;
      }
      const token = newToken();
      store.insert('pendingSignups', { id: digest(token), email, passwordHash, workspaceName: name, expiresAt: clock.now() + SIGNUP_TTL_MS });
      await mailer.send({
        to: email,
        subject: 'Confirm your Team Notes account',
        text: `Welcome to Team Notes! Confirm your account within 24 hours:\n\n${publicUrl}/confirm?token=${token}\n`,
      });
    },

    confirm(body) {
      const invalid = new HttpError(400, 'the confirmation link is invalid or has expired');
      if (typeof body.token !== 'string' || !TOKEN.test(body.token)) throw invalid;
      const id = digest(body.token);
      const pending = store.get('pendingSignups', id);
      if (!pending) throw invalid;
      store.remove('pendingSignups', id); // single use, removed before anything else can happen
      const now = clock.now();
      if (pending.expiresAt <= now || findUser(pending.email)) throw invalid;
      for (const other of store.find('pendingSignups', (p) => p.email === pending.email)) store.remove('pendingSignups', other.id);
      const workspace = store.insert('workspaces', { name: pending.workspaceName, createdAt: now });
      const user = store.insert('users', { email: pending.email, passwordHash: pending.passwordHash, role: 'admin', workspaceId: workspace.id, createdAt: now });
      return { user: publicUser(user), workspace: publicWorkspace(workspace) };
    },

    async login(body) {
      if (typeof body.email !== 'string' || typeof body.password !== 'string') throw new HttpError(400, 'email and password are required');
      const email = normalizeEmail(body.email);
      const now = clock.now();
      const locked = beginLogin(email, now);
      if (locked > 0) throw new HttpError(429, 'too many failed attempts, try again later', { 'retry-after': String(Math.ceil(locked / 1000)) });
      const user = findUser(email);
      if (!user && !dummyHash) dummyHash = await passwords.hash(newToken());
      const ok = await passwords.verify(body.password, user ? user.passwordHash : dummyHash);
      // One answer for an unknown address and a wrong password.
      if (!user || !ok) throw new HttpError(401, 'invalid email or password');
      store.remove('loginAttempts', digest(`login:${email}`));
      const token = newToken();
      store.insert('sessions', { id: digest(token), userId: user.id, expiresAt: now + SESSION_TTL_MS });
      return { token, user: publicUser(user) };
    },

    // The user behind the request's bearer token, with the session id, or null.
    authenticate(req) {
      const match = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '');
      if (!match || !TOKEN.test(match[1])) return null;
      const sessionId = digest(match[1]);
      const session = store.get('sessions', sessionId);
      if (!session) return null;
      if (session.expiresAt <= clock.now()) {
        store.remove('sessions', sessionId);
        return null;
      }
      const user = store.get('users', session.userId);
      return user ? { user, sessionId } : null;
    },

    logout(sessionId) {
      store.remove('sessions', sessionId);
    },

    me(user) {
      return { user: publicUser(user), workspace: publicWorkspace(store.get('workspaces', user.workspaceId)) };
    },

    async addMember(admin, body) {
      if (admin.role !== 'admin') throw new HttpError(403, 'only workspace admins can add members');
      const email = requireEmail(body.email);
      const password = requirePassword(body.password);
      const role = body.role === undefined ? 'member' : body.role;
      if (role !== 'member' && role !== 'admin') throw new HttpError(400, 'role must be "member" or "admin"');
      const passwordHash = await passwords.hash(password);
      if (findUser(email)) throw new HttpError(409, 'this address already has an account');
      const user = store.insert('users', { email, passwordHash, role, workspaceId: admin.workspaceId, createdAt: clock.now() });
      return { member: publicUser(user) };
    },
  };
}

module.exports = { createAccounts, normalizeEmail, publicUser };
