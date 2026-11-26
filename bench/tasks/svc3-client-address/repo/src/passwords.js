'use strict';
const crypto = require('node:crypto');

// Password hashing with scrypt (N = 2^14, r = 8, p = 1) and a random 16-byte salt per password.
const PARAMS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEY_LENGTH = 32;

function scrypt(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, KEY_LENGTH, PARAMS, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

async function verifyPassword(password, stored) {
  const [scheme, salt, key] = String(stored).split('$');
  if (scheme !== 'scrypt' || !salt || !key) return false;
  const expected = Buffer.from(key, 'base64');
  const actual = await scrypt(password, Buffer.from(salt, 'base64'));
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

// A hash of a random password, so that a sign-in to an unknown account costs as much as one to a known account.
let dummy = null;
async function dummyHash() {
  dummy ??= await hashPassword(crypto.randomBytes(16).toString('hex'));
  return dummy;
}

module.exports = { hashPassword, verifyPassword, dummyHash };
