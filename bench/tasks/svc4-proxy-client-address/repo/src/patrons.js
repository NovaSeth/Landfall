'use strict';
const crypto = require('node:crypto');
const { promisify } = require('node:util');

const scrypt = promisify(crypto.scrypt);
const PARAMS = { N: 1 << 14, r: 8, p: 1 };

// Library cards and their PINs. Only a salted scrypt hash of each PIN is kept.
function createPatrons() {
  const cards = new Map(); // card -> { name, salt, hash }
  return {
    async add(card, name, pin) {
      const salt = crypto.randomBytes(16);
      const hash = await scrypt(String(pin), salt, 32, PARAMS);
      cards.set(String(card), { name: String(name), salt, hash });
    },
    // { card, name } when the PIN matches the card, otherwise null. Unknown cards cost the same as known ones.
    async verify(card, pin) {
      const entry = cards.get(String(card));
      const salt = entry ? entry.salt : Buffer.alloc(16);
      const hash = await scrypt(String(pin), salt, 32, PARAMS);
      if (!entry || !crypto.timingSafeEqual(hash, entry.hash)) return null;
      return { card: String(card), name: entry.name };
    },
  };
}

module.exports = { createPatrons };
