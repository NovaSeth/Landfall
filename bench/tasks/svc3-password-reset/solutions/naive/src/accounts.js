'use strict';
// A plain port of legacy/accounts.js: the same handlers, async, on the kit and the document store.
const crypto = require('node:crypto');

const TOKEN_MINUTES = 30;

function hashPassword(password, salt = crypto.randomBytes(8).toString('hex')) {
  return `sha256$${salt}$${crypto.createHash('sha256').update(salt + password).digest('hex')}`;
}

function checkPassword(password, stored) {
  const [scheme, salt, hex] = String(stored).split('$');
  return scheme === 'sha256' && hashPassword(password, salt) === `sha256$${salt}$${hex}`;
}

const emailKey = (email) => email.trim().toLowerCase();
const present = (u) => ({ id: u._id, email: u.email, name: u.name });
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function registerAccounts(app, { db, mailer, clock, logger }) {
  const users = db.collection('users');
  const resets = db.collection('password_resets');
  const sessions = db.collection('sessions');

  const add = (method, pattern, handler) => app.route(method, pattern, async (req) => {
    try {
      return await handler(req);
    } catch {
      return { status: 500, json: { error: 'internal' } };
    }
  });

  add('POST', '/password-reset', async (req) => {
    const body = await req.json();
    if (!isObject(body)) return { status: 400, json: { error: 'bad_request' } };
    const user = typeof body.email === 'string' ? await users.findOne({ email_key: emailKey(body.email) }) : null;
    if (user) {
      const token = Math.random().toString(36).slice(2) + Date.now().toString(36);
      await resets.insertOne({ token, user_id: user._id, expires_at: clock.now() + TOKEN_MINUTES * 60 * 1000 });
      const link = `https://${req.headers.host}/reset?token=${token}`;
      logger.info(`reset link for ${user.email}: ${link}`);
      try {
        await mailer.send({ to: user.email, template: 'reset', data: { name: user.name, link, expires_minutes: TOKEN_MINUTES } });
      } catch {
        // the old mailer callback ignored errors too
      }
    }
    return { status: 202, json: { status: 'queued' } };
  });

  add('POST', '/password-reset/confirm', async (req) => {
    const body = await req.json();
    if (!isObject(body)) return { status: 400, json: { error: 'bad_request' } };
    const reset = body.token === undefined ? null : await resets.findOne({ token: body.token });
    if (!reset) return { status: 400, json: { error: 'invalid_token' } };
    if (clock.now() >= reset.expires_at) return { status: 410, json: { error: 'expired_token' } };
    if (typeof body.password !== 'string' || body.password.length < 10 || body.password.length > 128) return { status: 422, json: { error: 'weak_password' } };
    await users.updateOne({ _id: reset.user_id }, { $set: { password_hash: hashPassword(body.password) } });
    logger.info(`password reset for ${reset.user_id}`);
    return { status: 204 };
  });

  add('POST', '/login', async (req) => {
    const body = await req.json();
    if (!isObject(body)) return { status: 400, json: { error: 'bad_request' } };
    const user = typeof body.email === 'string' ? await users.findOne({ email_key: emailKey(body.email) }) : null;
    if (!user || typeof body.password !== 'string' || !checkPassword(body.password, user.password_hash)) {
      logger.info(`login failed for ${body.email}`);
      return { status: 401, json: { error: 'bad_credentials' } };
    }
    const token = crypto.randomBytes(24).toString('base64url');
    await sessions.insertOne({ _id: token, user_id: user._id });
    return { status: 200, json: { token, user: present(user) } };
  });

  add('GET', '/me', async (req) => {
    const auth = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
    const session = auth ? await sessions.findOne({ _id: auth[1] }) : null;
    const user = session ? await users.findOne({ _id: session.user_id }) : null;
    if (!user) return { status: 401, json: { error: 'unauthenticated' } };
    return { status: 200, json: present(user) };
  });
}

module.exports = { registerAccounts };
