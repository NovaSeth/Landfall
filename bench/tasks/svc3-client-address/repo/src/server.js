'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const { hashPassword, verifyPassword, dummyHash } = require('./passwords.js');
const { clientAddress } = require('./client-address.js');

const MAX_BODY_BYTES = 16 * 1024;
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const RESET_TTL = 30 * MINUTE;

const LIMITS = {
  loginByAddress: { max: 5, windowMs: 15 * MINUTE },
  loginByAccount: { max: 10, windowMs: 15 * MINUTE },
  reset: { max: 3, windowMs: HOUR },
  signup: { max: 5, windowMs: HOUR },
};

const silentLogger = { info() {}, warn() {}, error() {} };
const noAudit = { record() {} };

// Reads a JSON request body. Resolves to undefined when the body is missing, too large or not valid JSON.
function readJson(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size === 0 || size > MAX_BODY_BYTES) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(undefined);
      }
    });
    req.on('error', () => resolve(undefined));
  });
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const normalizeEmail = (value) => value.trim().toLowerCase();
const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');

function validEmail(value) {
  if (typeof value !== 'string') return false;
  const email = normalizeEmail(value);
  if (email.length === 0 || email.length > 254 || /\s/.test(email)) return false;
  const at = email.indexOf('@');
  return at > 0 && at === email.lastIndexOf('@') && at < email.length - 1;
}
const validPassword = (value) => typeof value === 'string' && value.length >= 8 && value.length <= 128;

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, clock, mailer, audit, logger, config.
function createServer({ store, mailer, audit = noAudit, clock = { now: () => Date.now() }, logger = silentLogger, config = {} }) {
  const resetUrl = config.resetUrl ?? 'http://localhost:8080/reset';
  const iso = () => new Date(clock.now()).toISOString();
  const record = (event, address, fields = {}) => audit.record({ at: iso(), event, address, ...fields });

  async function sessionOf(req) {
    const match = /^Bearer ([A-Za-z0-9_-]{1,200})$/.exec(req.headers.authorization ?? '');
    if (!match) return null;
    const session = await store.getSession(digest(match[1]));
    return session ? { ...session, digest: digest(match[1]) } : null;
  }

  async function signup(req, send) {
    const address = clientAddress(req, config);
    const body = await readJson(req);
    if (!isObject(body) || !validEmail(body.email) || !validPassword(body.password)) return send(400, { error: 'invalid email or password' });
    const count = await store.hit(`signup:${address}`, LIMITS.signup.windowMs, clock.now());
    if (count > LIMITS.signup.max) return send(429, { error: 'too many sign-ups, try again later' });
    const email = normalizeEmail(body.email);
    const user = { id: `u_${crypto.randomBytes(8).toString('hex')}`, email, passwordHash: await hashPassword(body.password), createdAt: clock.now() };
    if (!(await store.insertUser(user))) return send(409, { error: 'an account with this email exists' });
    record('signup', address, { userId: user.id, email });
    return send(201, { id: user.id, email });
  }

  async function login(req, send) {
    const address = clientAddress(req, config);
    const body = await readJson(req);
    if (!isObject(body) || typeof body.email !== 'string' || typeof body.password !== 'string' || body.password.length > 1024) {
      return send(400, { error: 'invalid request' });
    }
    const email = normalizeEmail(body.email);
    const now = clock.now();
    const byAddress = await store.peek(`login-address:${address}`, now);
    const byAccount = await store.peek(`login-account:${email}`, now);
    if (byAddress >= LIMITS.loginByAddress.max || byAccount >= LIMITS.loginByAccount.max) {
      record('login.throttled', address, { email });
      return send(429, { error: 'too many attempts, try again later' });
    }
    const user = await store.getUserByEmail(email);
    const ok = await verifyPassword(body.password, user ? user.passwordHash : await dummyHash());
    if (!user || !ok) {
      await store.hit(`login-address:${address}`, LIMITS.loginByAddress.windowMs, now);
      await store.hit(`login-account:${email}`, LIMITS.loginByAccount.windowMs, now);
      record('login.failure', address, { email, ...(user ? { userId: user.id } : {}) });
      return send(401, { error: 'invalid email or password' });
    }
    const token = newToken();
    await store.insertSession({ digest: digest(token), id: `s_${crypto.randomBytes(6).toString('hex')}`, userId: user.id, createdAt: now, address });
    record('login.success', address, { userId: user.id, email });
    return send(200, { token });
  }

  async function sessions(req, send) {
    const session = await sessionOf(req);
    if (!session) return send(401, { error: 'sign in first' });
    const list = await store.listSessions(session.userId);
    return send(200, {
      sessions: list.map((s) => ({ id: s.id, createdAt: new Date(s.createdAt).toISOString(), address: s.address, current: s.digest === session.digest })),
    });
  }

  async function logout(req, send) {
    const session = await sessionOf(req);
    if (!session) return send(401, { error: 'sign in first' });
    await store.removeSession(session.digest);
    const user = await store.getUser(session.userId);
    record('logout', clientAddress(req, config), { userId: session.userId, ...(user ? { email: user.email } : {}) });
    return send(204);
  }

  async function requestReset(req, send) {
    const address = clientAddress(req, config);
    const body = await readJson(req);
    if (!isObject(body) || !validEmail(body.email)) return send(400, { error: 'invalid email' });
    const count = await store.hit(`reset:${address}`, LIMITS.reset.windowMs, clock.now());
    if (count > LIMITS.reset.max) return send(429, { error: 'too many reset requests, try again later' });
    const email = normalizeEmail(body.email);
    const user = await store.getUserByEmail(email);
    if (user) {
      const token = newToken();
      await store.insertReset({ digest: digest(token), userId: user.id, expiresAt: clock.now() + RESET_TTL });
      await mailer.send({
        to: user.email,
        subject: 'Reset your password',
        text: `Someone asked to reset the password of your account. If it was you, open ${resetUrl}?token=${token} within 30 minutes. If it was not, ignore this e-mail.`,
      });
    }
    record('password_reset.requested', address, { email, ...(user ? { userId: user.id } : {}) });
    return send(202, { ok: true });
  }

  async function confirmReset(req, send) {
    const address = clientAddress(req, config);
    const body = await readJson(req);
    if (!isObject(body) || typeof body.token !== 'string' || body.token.length > 200 || !validPassword(body.password)) {
      return send(400, { error: 'invalid token or password' });
    }
    const reset = await store.takeReset(digest(body.token));
    if (!reset || clock.now() >= reset.expiresAt) return send(400, { error: 'invalid token or password' });
    const user = await store.updateUser(reset.userId, { passwordHash: await hashPassword(body.password) });
    if (!user) return send(400, { error: 'invalid token or password' });
    await store.removeSessionsOf(user.id);
    record('password_reset.completed', address, { userId: user.id, email: user.email });
    return send(204);
  }

  const routes = {
    'POST /signup': signup,
    'POST /login': login,
    'GET /sessions': sessions,
    'POST /logout': logout,
    'POST /password-reset': requestReset,
    'POST /password-reset/confirm': confirmReset,
    'GET /health': (req, send) => send(200, { ok: true }),
  };

  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      if (body === undefined) {
        res.writeHead(status, { 'cache-control': 'no-store' });
        return res.end();
      }
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      return res.end(JSON.stringify(body));
    };
    try {
      const path = req.url.split('?', 1)[0];
      const route = routes[`${req.method} ${path}`];
      if (!route) return send(404, { error: 'not found' });
      return await route(req, send);
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson };
