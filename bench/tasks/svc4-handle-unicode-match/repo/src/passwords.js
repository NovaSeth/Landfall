'use strict';
const crypto = require('node:crypto');
const { promisify } = require('node:util');

const scrypt = promisify(crypto.scrypt);
const PARAMS = { N: 1 << 14, r: 8, p: 1 };

// "scrypt$<salt>$<hash>", both base64url.
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(String(password), salt, 32, PARAMS);
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

async function verifyPassword(password, stored) {
  const [scheme, salt, hash] = String(stored ?? '').split('$');
  const expected = scheme === 'scrypt' && salt && hash ? Buffer.from(hash, 'base64url') : Buffer.alloc(32);
  const actual = await scrypt(String(password), salt ? Buffer.from(salt, 'base64url') : Buffer.alloc(16), 32, PARAMS);
  return scheme === 'scrypt' && expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

module.exports = { hashPassword, verifyPassword };
