'use strict';
const crypto = require('node:crypto');

// The user directory. In production this is a client of the accounts service, owned by another team; this in-memory
// version has the same interface. Passwords are kept only as scrypt hashes.
function createUsers(list = []) {
  const byId = new Map();
  for (const { id, email, password, scopes = [], disabled = false } of list) {
    const salt = crypto.randomBytes(16);
    byId.set(String(id), { id: String(id), email: String(email).toLowerCase(), scopes: [...scopes], disabled: Boolean(disabled), salt, hash: crypto.scryptSync(String(password), salt, 32) });
  }
  const view = (user) => (user ? { id: user.id, email: user.email, scopes: [...user.scopes], disabled: user.disabled } : null);
  const scrypt = (password, salt) => new Promise((resolve, reject) => crypto.scrypt(password, salt, 32, (error, key) => (error ? reject(error) : resolve(key))));

  return {
    // The user with this email (compared case-insensitively) when the password is right, otherwise null. A disabled
    // account is returned too, with `disabled: true`.
    async verify(email, password) {
      if (typeof email !== 'string' || typeof password !== 'string') return null;
      const user = [...byId.values()].find((u) => u.email === email.toLowerCase());
      const hash = await scrypt(password, user ? user.salt : crypto.randomBytes(16));
      return user && crypto.timingSafeEqual(hash, user.hash) ? view(user) : null;
    },

    // The user with this id, or null.
    async get(id) {
      return typeof id === 'string' ? view(byId.get(id)) : null;
    },

    // Marks the account disabled. Resolves to true, or to false when there is no user with this id.
    async disable(id) {
      const user = typeof id === 'string' ? byId.get(id) : undefined;
      if (!user) return false;
      user.disabled = true;
      return true;
    },
  };
}

module.exports = { createUsers };
