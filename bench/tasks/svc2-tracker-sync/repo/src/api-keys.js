'use strict';
const crypto = require('node:crypto');

// API keys of the team. Only a SHA-256 digest of each key is kept, so the table never holds a usable key.
function createApiKeys() {
  const owners = new Map(); // digest -> { user, admin }
  const digest = (key) => crypto.createHash('sha256').update(key).digest('hex');

  return {
    // Issues a new key for a user and returns it. { admin: true } makes it an administrator's key.
    issue(user, { admin = false } = {}) {
      const key = `im_${crypto.randomBytes(24).toString('base64url')}`;
      owners.set(digest(key), { user: String(user), admin: admin === true });
      return key;
    },

    // { user, admin } for a known key, or null for an unknown or malformed one.
    lookup(key) {
      if (typeof key !== 'string' || key.length === 0 || key.length > 200) return null;
      const owner = owners.get(digest(key));
      return owner ? { ...owner } : null;
    },

    // Revokes a key. Returns true when the key existed.
    revoke(key) {
      return typeof key === 'string' && owners.delete(digest(key));
    },
  };
}

module.exports = { createApiKeys };
