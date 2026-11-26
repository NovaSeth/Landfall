'use strict';
const crypto = require('node:crypto');

// API keys. Only a SHA-256 digest of each key is kept, so the table never holds a usable key.
function createApiKeys() {
  const users = new Map(); // digest -> user id
  const digest = (key) => crypto.createHash('sha256').update(key).digest('hex');

  return {
    // Issues a new key for a user id and returns it.
    issue(userId) {
      const key = `pf_${crypto.randomBytes(24).toString('base64url')}`;
      users.set(digest(key), String(userId));
      return key;
    },
    // The user id of this key, or null for an unknown or malformed key.
    userFor(key) {
      if (typeof key !== 'string' || key.length === 0 || key.length > 200) return null;
      return users.get(digest(key)) ?? null;
    },
  };
}

module.exports = { createApiKeys };
