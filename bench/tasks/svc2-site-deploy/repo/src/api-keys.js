'use strict';
const crypto = require('node:crypto');

// API keys for signed-in users. Only a SHA-256 digest of each key is kept, so the table never holds a usable key.
function createApiKeys() {
  const users = new Map(); // digest -> user id
  const digest = (key) => crypto.createHash('sha256').update(key).digest('hex');

  return {
    // Issues a new key for a user id and returns it. The caller hands the key to the user; it is not stored.
    issue(userId) {
      const key = `sp_${crypto.randomBytes(24).toString('base64url')}`;
      users.set(digest(key), String(userId));
      return key;
    },

    // The user id that owns this key, or null for an unknown or malformed key.
    userFor(key) {
      if (typeof key !== 'string' || key.length === 0 || key.length > 200) return null;
      return users.get(digest(key)) ?? null;
    },

    // Revokes a key. Returns true when the key existed.
    revoke(key) {
      return typeof key === 'string' && users.delete(digest(key));
    },
  };
}

module.exports = { createApiKeys };
