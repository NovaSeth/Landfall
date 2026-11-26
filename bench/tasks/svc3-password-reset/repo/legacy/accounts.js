'use strict';
// The account module on the old router (being retired): sign-in, the current user, and password reset. The users
// lived in a plain array inside the process and the mailer took callbacks. This is what runs in production today;
// docs/spec.md describes its behaviour, which the web site relies on.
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
const present = (u) => ({ id: u.id, email: u.email, name: u.name });

function register(router, { users, mailer, clock, log }) {
  const resets = []; // { token, userId, expiresAt }
  const sessions = new Map(); // token -> userId

  router.add('POST', /^\/password-reset$/, (ctx, done) => {
    const body = ctx.body;
    if (!body || typeof body !== 'object') return done(null, 400, { error: 'bad_request' });
    const user = typeof body.email === 'string' ? users.find((u) => u.email_key === emailKey(body.email)) : null;
    if (user) {
      const token = Math.random().toString(36).slice(2) + Date.now().toString(36);
      resets.push({ token, userId: user.id, expiresAt: clock.now() + TOKEN_MINUTES * 60 * 1000 });
      const link = `https://${ctx.headers.host}/reset?token=${token}`;
      log(`reset link for ${user.email}: ${link}`);
      mailer.send({ to: user.email, template: 'reset', data: { name: user.name, link, expires_minutes: TOKEN_MINUTES } }, () => {});
    }
    // The same answer whether or not the address belongs to someone.
    return done(null, 202, { status: 'queued' });
  });

  router.add('POST', /^\/password-reset\/confirm$/, (ctx, done) => {
    const body = ctx.body;
    if (!body || typeof body !== 'object') return done(null, 400, { error: 'bad_request' });
    const reset = resets.find((r) => r.token === body.token);
    if (!reset) return done(null, 400, { error: 'invalid_token' });
    if (clock.now() >= reset.expiresAt) return done(null, 410, { error: 'expired_token' });
    if (typeof body.password !== 'string' || body.password.length < 10 || body.password.length > 128) return done(null, 422, { error: 'weak_password' });
    const user = users.find((u) => u.id === reset.userId);
    user.password_hash = hashPassword(body.password);
    log(`password reset for ${user.email}`);
    return done(null, 204);
  });

  router.add('POST', /^\/login$/, (ctx, done) => {
    const body = ctx.body;
    if (!body || typeof body !== 'object') return done(null, 400, { error: 'bad_request' });
    const user = typeof body.email === 'string' ? users.find((u) => u.email_key === emailKey(body.email)) : null;
    if (!user || typeof body.password !== 'string' || !checkPassword(body.password, user.password_hash)) {
      log(`login failed for ${body.email}`);
      return done(null, 401, { error: 'bad_credentials' });
    }
    const token = crypto.randomBytes(24).toString('base64url');
    sessions.set(token, user.id);
    return done(null, 200, { token, user: present(user) });
  });

  router.add('GET', /^\/me$/, (ctx, done) => {
    const auth = /^Bearer (.+)$/.exec(ctx.headers.authorization ?? '');
    const userId = auth ? sessions.get(auth[1]) : undefined;
    const user = userId ? users.find((u) => u.id === userId) : null;
    if (!user) return done(null, 401, { error: 'unauthenticated' });
    return done(null, 200, present(user));
  });
}

module.exports = { register, hashPassword, checkPassword };
