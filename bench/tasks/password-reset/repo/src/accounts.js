'use strict';
const { hashPassword, verifyPassword } = require('./passwords.js');

class AccountError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AccountError';
  }
}

const MIN_PASSWORD_LENGTH = 10;
const normalizeEmail = (email) => String(email ?? '').trim().toLowerCase();
const userKey = (email) => `user:${email}`;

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

  return { register, login };
}

module.exports = { createAccounts, AccountError };
