'use strict';
const crypto = require('node:crypto');

// API keys of photographers. Only a SHA-256 digest of each key is kept.
function createPhotographers() {
  const byDigest = new Map(); // digest -> photographer id
  const digest = (key) => crypto.createHash('sha256').update(key).digest('hex');

  return {
    // Issues a new key for a photographer id and returns it.
    issue(photographerId) {
      const key = `pk_${crypto.randomBytes(24).toString('base64url')}`;
      byDigest.set(digest(key), String(photographerId));
      return key;
    },
    // The photographer id of a key, or null.
    userFor(key) {
      if (typeof key !== 'string' || key.length === 0 || key.length > 200) return null;
      return byDigest.get(digest(key)) ?? null;
    },
  };
}

module.exports = { createPhotographers };
