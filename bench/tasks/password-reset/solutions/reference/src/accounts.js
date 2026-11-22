'use strict';
const crypto = require('node:crypto');
const { hashPassword, verifyPassword } = require('./passwords.js');

class AccountError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AccountError';
  }
}

const MIN_PASSWORD_LENGTH = 10;
const RESET_URL = 'https://app.example.test/reset';
const RESET_TTL_MS = 60 * 60 * 1000; // a reset link works for one hour
const normalizeEmail = (email) => String(email ?? '').trim().toLowerCase();
const userKey = (email) => `user:${email}`;
// Only a digest of a reset token is stored, so a leaked store does not hand out working links.
const tokenDigest = (token) => crypto.createHash('sha256').update(token).digest('hex');
const resetKey = (digest) => `reset:${digest}`;

function checkPassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new AccountError(`the password must have at least ${MIN_PASSWORD_LENGTH} characters`);
  }
}

// createAccounts({ store, mailer, clock }) - see README.md for the contract of each dependency.
function createAccounts({ store, mailer, clock }) {
  async function register(email, password) {
    const address = normalizeEmail(email);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) throw new AccountError('invalid e-mail address');
    checkPassword(password);
    if (await store.get(userKey(address))) throw new AccountError('this e-mail address is already registered');
    await store.set(userKey(address), { email: address, passwordHash: await hashPassword(password), createdAt: clock.now() });
    await mailer.send(address, 'Welcome', 'Your account is ready. Sign in at https://app.example.test/login');
    return { email: address };
  }

  // One error for an unknown address and a wrong password: login must not tell which addresses are registered.
  async function login(email, password) {
    const user = await store.get(userKey(normalizeEmail(email)));
    if (!user || !(await verifyPassword(String(password ?? ''), user.passwordHash))) {
      throw new AccountError('wrong e-mail address or password');
    }
    return { email: user.email };
  }

  // Mails a one-time reset link to the account holder. An unknown address gets the same (empty) result and no mail,
  // so the call cannot be used to find out which addresses are registered. A new link replaces any earlier one.
  async function requestReset(email) {
    const address = normalizeEmail(email);
    const user = await store.get(userKey(address));
    if (!user) return;
    const token = crypto.randomBytes(32).toString('base64url');
    const digest = tokenDigest(token);
    if (user.resetDigest) await store.delete(resetKey(user.resetDigest));
    await store.set(resetKey(digest), { email: address, expiresAt: clock.now() + RESET_TTL_MS });
    await store.set(userKey(address), { ...user, resetDigest: digest });
    await mailer.send(
      address,
      'Reset your password',
      `Open this link to choose a new password:\n${RESET_URL}?token=${token}\n\n` +
        'The link works once and expires in one hour. If you did not ask for it, ignore this e-mail.',
    );
  }

  // Sets a new password with a token from requestReset. The token is consumed: it never works a second time.
  async function confirmReset(token, newPassword) {
    const invalid = () => new AccountError('this reset link is invalid or has expired');
    if (typeof token !== 'string' || token === '') throw invalid();
    const digest = tokenDigest(token);
    const pending = await store.get(resetKey(digest));
    if (!pending) throw invalid();
    if (clock.now() >= pending.expiresAt) {
      await store.delete(resetKey(digest));
      throw invalid();
    }
    checkPassword(newPassword); // before consuming the token, so the user can retry with a longer password
    const passwordHash = await hashPassword(newPassword);
    // Re-read after the slow hash: the token may have been used or replaced in the meantime.
    const user = await store.get(userKey(pending.email));
    if (!user || user.resetDigest !== digest || !(await store.get(resetKey(digest)))) throw invalid();
    await store.delete(resetKey(digest));
    const { resetDigest, ...rest } = user;
    await store.set(userKey(user.email), { ...rest, passwordHash });
  }

  return { register, login, requestReset, confirmReset };
}

module.exports = { createAccounts, AccountError };
