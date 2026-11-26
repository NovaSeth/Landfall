'use strict';
const crypto = require('node:crypto');

// Wiki accounts. Passwords are kept as scrypt hashes with a random salt each.
const PARAMS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function scrypt(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(String(password), salt, 32, PARAMS, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

function createUsers() {
  const accounts = new Map(); // username -> { salt, key }
  const dummy = { salt: crypto.randomBytes(16), key: crypto.randomBytes(32) };

  return {
    // Creates an account (synchronously, for setting up). Returns the username.
    add(username, password) {
      const salt = crypto.randomBytes(16);
      accounts.set(String(username), { salt, key: crypto.scryptSync(String(password), salt, 32, PARAMS) });
      return String(username);
    },
    // Resolves to the username when the password is right, otherwise to null. Unknown users cost the same.
    async verify(username, password) {
      if (typeof username !== 'string' || typeof password !== 'string' || password.length > 1024) return null;
      const account = accounts.get(username) ?? dummy;
      const key = await scrypt(password, account.salt);
      return crypto.timingSafeEqual(key, account.key) && account !== dummy ? username : null;
    },
  };
}

module.exports = { createUsers };
