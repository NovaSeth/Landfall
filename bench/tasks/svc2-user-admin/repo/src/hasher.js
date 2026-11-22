'use strict';
const crypto = require('node:crypto');
const { promisify } = require('node:util');

const scrypt = promisify(crypto.scrypt);
const KEY_LENGTH = 32;

// The production password hasher: salted scrypt. Tests pass a fast fake with the same two methods.
function createHasher() {
  return {
    async hash(password) {
      const salt = crypto.randomBytes(16);
      const key = await scrypt(String(password), salt, KEY_LENGTH);
      return `scrypt$${salt.toString('base64url')}$${key.toString('base64url')}`;
    },

    async verify(password, hash) {
      const [scheme, salt, key] = String(hash).split('$');
      if (scheme !== 'scrypt' || !salt || !key) return false;
      const expected = Buffer.from(key, 'base64url');
      const actual = await scrypt(String(password), Buffer.from(salt, 'base64url'), expected.length || KEY_LENGTH);
      return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
    },
  };
}

module.exports = { createHasher };
