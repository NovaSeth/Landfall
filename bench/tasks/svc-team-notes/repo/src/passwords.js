'use strict';
const crypto = require('node:crypto');

const KEY_LENGTH = 32;

function scrypt(password, salt, N) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, KEY_LENGTH, { N, r: 8, p: 1, maxmem: 256 * N * 8 }, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

// createPasswords({ N }) hashes passwords with salted scrypt. A hash is the string "scrypt$<N>$<salt>$<key>".
// Tests pass a small N to stay fast; production keeps the default.
function createPasswords({ N = 2 ** 15 } = {}) {
  return {
    async hash(password) {
      if (typeof password !== 'string') throw new TypeError('password must be a string');
      const salt = crypto.randomBytes(16);
      const key = await scrypt(password, salt, N);
      return `scrypt$${N}$${salt.toString('base64url')}$${key.toString('base64url')}`;
    },

    // True when the password matches the hash; false for a wrong password or a malformed hash.
    async verify(password, hash) {
      if (typeof password !== 'string' || typeof hash !== 'string') return false;
      const [scheme, cost, salt, key] = hash.split('$');
      const n = Number(cost);
      if (scheme !== 'scrypt' || !Number.isInteger(n) || n < 2 || !salt || !key) return false;
      const expected = Buffer.from(key, 'base64url');
      const actual = await scrypt(password, Buffer.from(salt, 'base64url'), n);
      return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
    },
  };
}

module.exports = { createPasswords };
