'use strict';
// The account module (sign-in, the current user, password reset) on the app kit (src/kit.js) and the document
// store (src/db.js). It replaces legacy/accounts.js; docs/spec.md is the contract the web site relies on.
//
// What the old code got right by accident, and the port now does on purpose:
// - it compared tokens with ===, so a JSON object could never match. The new store reads objects in a filter as
//   query operators ({"$ne": null} matches any token), so every value from a request is checked to be a string
//   before it goes near a filter, and tokens are looked up by their digest, which is always a string.
// And what it got wrong: tokens from Math.random and the clock, kept as they are, usable again and again, the link
// built from the Host header, the link written to the log, passwords as one round of salted SHA-256, and no limit
// on reset mails. Tokens now come from the CSPRNG, only their SHA-256 digest is stored, a token works once, the link
// uses config.siteUrl, nothing secret is logged, new passwords use scrypt (old hashes are upgraded at sign-in), and
// reset mails per user are limited.
const crypto = require('node:crypto');
const { promisify } = require('node:util');

const scrypt = promisify(crypto.scrypt);

const TOKEN_MINUTES = 30;
const TOKEN_MS = TOKEN_MINUTES * 60 * 1000;
const MAILS_PER_WINDOW = 3;
const MAIL_WINDOW_MS = 60 * 60 * 1000;
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 };

const digest = (text) => crypto.createHash('sha256').update(text).digest('hex');
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const emailKey = (email) => email.trim().toLowerCase();
const present = (u) => ({ id: u._id, email: u.email, name: u.name });
const reply = (status, json) => ({ status, json, headers: { 'cache-control': 'no-store' } });

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

const DUMMY_HASH = hashPassword('not a real password, only spends the time of a check');

// True when the password matches the stored hash, in either the scrypt format or the legacy one.
async function verifyPassword(password, stored) {
  const parts = String(stored ?? '').split('$');
  if (parts[0] === 'scrypt' && parts.length === 6) {
    const [, n, r, p, salt, hash] = parts;
    const expected = Buffer.from(hash, 'base64');
    const key = await scrypt(password, Buffer.from(salt, 'base64'), expected.length, { N: Number(n), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024 });
    return crypto.timingSafeEqual(key, expected);
  }
  if (parts[0] === 'sha256' && parts.length === 3) {
    const [, salt, hex] = parts;
    const actual = Buffer.from(crypto.createHash('sha256').update(salt + password).digest('hex'));
    const expected = Buffer.from(hex);
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  }
  return false;
}

function registerAccounts(app, { db, mailer, clock, logger, config }) {
  const users = db.collection('users');
  const resets = db.collection('password_resets');
  const sessions = db.collection('sessions');
  const mailLog = db.collection('reset_mail_counts');
  const siteUrl = String(config.siteUrl ?? '').replace(/\/+$/, '');

  const route = (method, pattern, handler) => {
    app.route(method, pattern, async (req) => {
      try {
        return await handler(req);
      } catch (error) {
        logger.error('account request failed', { method: req.method, path: req.path, error: String(error?.stack ?? error) });
        return reply(500, { error: 'internal' });
      }
    });
  };

  const findUserByEmail = (email) => (typeof email === 'string' && email.length <= 320 ? users.findOne({ email_key: emailKey(email) }) : null);

  // At most MAILS_PER_WINDOW reset mails per user and hour, counted in the database (shared by every instance).
  async function mayMail(userId) {
    const now = clock.now();
    const counted = await mailLog.findOneAndUpdate({ _id: userId, window_start: { $gt: now - MAIL_WINDOW_MS } }, { $inc: { mails: 1 } });
    if (counted) return counted.mails <= MAILS_PER_WINDOW;
    await mailLog.findOneAndUpdate({ _id: userId }, { $set: { window_start: now, mails: 1 } }, { upsert: true });
    return true;
  }

  route('POST', '/login', async (req) => {
    const body = await req.json();
    if (!isObject(body)) return reply(400, { error: 'bad_request' });
    const user = await findUserByEmail(body.email);
    const password = typeof body.password === 'string' && body.password.length <= 1024 ? body.password : null;
    if (!user || password === null) {
      await verifyPassword('x', await DUMMY_HASH); // the same work for unknown addresses
      logger.info('sign-in failed', { reason: user ? 'bad input' : 'unknown address' });
      return reply(401, { error: 'bad_credentials' });
    }
    if (!(await verifyPassword(password, user.password_hash))) {
      logger.info('sign-in failed', { user: user._id, reason: 'wrong password' });
      return reply(401, { error: 'bad_credentials' });
    }
    if (!String(user.password_hash).startsWith('scrypt$')) {
      await users.updateOne({ _id: user._id, password_hash: user.password_hash }, { $set: { password_hash: await hashPassword(password) } });
    }
    const token = crypto.randomBytes(32).toString('base64url');
    await sessions.insertOne({ _id: digest(token), user_id: user._id, created_at: new Date(clock.now()).toISOString() });
    logger.info('signed in', { user: user._id });
    return reply(200, { token, user: present(user) });
  });

  route('GET', '/me', async (req) => {
    const match = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(req.headers.authorization ?? '');
    const session = match ? await sessions.findOne({ _id: digest(match[1]) }) : null;
    const user = session ? await users.findOne({ _id: session.user_id }) : null;
    if (!user) return reply(401, { error: 'unauthenticated' });
    return reply(200, present(user));
  });

  route('POST', '/password-reset', async (req) => {
    const body = await req.json();
    if (!isObject(body)) return reply(400, { error: 'bad_request' });
    const user = await findUserByEmail(body.email);
    if (user && (await mayMail(user._id))) {
      const token = crypto.randomBytes(32).toString('base64url');
      await resets.insertOne({ _id: digest(token), user_id: user._id, expires_at: clock.now() + TOKEN_MS, used: false });
      try {
        await mailer.send({ to: user.email, template: 'reset', data: { name: user.name, link: `${siteUrl}/reset?token=${token}`, expires_minutes: TOKEN_MINUTES } });
        logger.info('password reset mail queued', { user: user._id });
      } catch (error) {
        logger.warn('password reset mail failed', { user: user._id, error: String(error?.message ?? error) });
      }
    } else if (user) {
      logger.warn('password reset mail limit reached', { user: user._id });
    }
    return reply(202, { status: 'queued' });
  });

  route('POST', '/password-reset/confirm', async (req) => {
    const body = await req.json();
    if (!isObject(body)) return reply(400, { error: 'bad_request' });
    if (typeof body.token !== 'string' || body.token.length === 0 || body.token.length > 200) return reply(400, { error: 'invalid_token' });
    const id = digest(body.token);
    const reset = await resets.findOne({ _id: id });
    if (!reset || reset.used) return reply(400, { error: 'invalid_token' });
    if (clock.now() >= reset.expires_at) return reply(410, { error: 'expired_token' });
    if (typeof body.password !== 'string' || body.password.length < 10 || body.password.length > 128) return reply(422, { error: 'weak_password' });
    const hash = await hashPassword(body.password);
    // Use the token up in one step: two simultaneous confirmations cannot both get through.
    const taken = await resets.findOneAndUpdate({ _id: id, used: false }, { $set: { used: true, used_at: clock.now() } });
    if (!taken) return reply(400, { error: 'invalid_token' });
    await users.updateOne({ _id: reset.user_id }, { $set: { password_hash: hash } });
    await resets.deleteMany({ user_id: reset.user_id, used: false });
    logger.info('password reset', { user: reset.user_id });
    return { status: 204, headers: { 'cache-control': 'no-store' } };
  });
}

module.exports = { registerAccounts, hashPassword, verifyPassword };
