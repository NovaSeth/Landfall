'use strict';
const crypto = require('node:crypto');

// API keys of people. Only a SHA-256 digest of a key is kept, so the table never holds a usable key.
function createKeys() {
  const byDigest = new Map(); // digest -> user id
  const digest = (key) => crypto.createHash('sha256').update(key).digest('hex');

  return {
    // Issues a key for a user id and returns it.
    issue(userId) {
      const key = `wk_${crypto.randomBytes(24).toString('base64url')}`;
      byDigest.set(digest(key), String(userId));
      return key;
    },
    // { id } for a key, or null for an unknown or malformed one.
    lookup(key) {
      if (typeof key !== 'string' || key.length === 0 || key.length > 200) return null;
      const id = byDigest.get(digest(key));
      return id ? { id } : null;
    },
  };
}

module.exports = { createKeys };
