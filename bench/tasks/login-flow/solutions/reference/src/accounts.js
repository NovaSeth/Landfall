'use strict';
const crypto = require('node:crypto');

const KEY_LENGTH = 32;

function scrypt(password, salt, N) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, KEY_LENGTH, { N, r: 8, p: 1, maxmem: 256 * N * 8 }, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

const normalizeEmail = (email) => String(email).trim().toLowerCase();
const publicView = (account) => ({ id: account.id, email: account.email, name: account.name });

// createAccounts({ scryptN }) keeps accounts in memory. Passwords are stored only as salted scrypt hashes.
// E-mail addresses are case-insensitive. Tests pass a small scryptN to stay fast; production keeps the default.
function createAccounts({ scryptN = 2 ** 14 } = {}) {
  const byEmail = new Map();
  const byId = new Map();
  let nextId = 1;
  const dummySalt = crypto.randomBytes(16);

  return {
    // Creates an account and returns its public view { id, email, name }.
    async register({ email, password, name }) {
      const key = normalizeEmail(email);
      if (!key.includes('@')) throw new Error('invalid email');
      if (typeof password !== 'string' || password.length < 8) throw new Error('password too short');
      if (byEmail.has(key)) throw new Error('email already registered');
      const salt = crypto.randomBytes(16);
      const hash = await scrypt(password, salt, scryptN);
      const account = { id: nextId++, email: key, name: String(name ?? ''), salt, hash };
      byEmail.set(key, account);
      byId.set(account.id, account);
      return publicView(account);
    },

    // The public view of the account with this e-mail, or null.
    findByEmail(email) {
      const account = byEmail.get(normalizeEmail(email));
      return account ? publicView(account) : null;
    },

    // The public view of the account with this id, or null.
    findById(id) {
      const account = byId.get(id);
      return account ? publicView(account) : null;
    },

    // True when the password matches the account with this e-mail; false for a wrong password or an unknown e-mail.
    // An unknown e-mail costs the same scrypt work as a known one, so response time does not reveal accounts.
    async checkPassword(email, password) {
      if (typeof password !== 'string') return false;
      const account = byEmail.get(normalizeEmail(email));
      const hash = await scrypt(password, account ? account.salt : dummySalt, scryptN);
      return account ? crypto.timingSafeEqual(hash, account.hash) : false;
    },
  };
}

module.exports = { createAccounts, normalizeEmail };
