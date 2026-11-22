'use strict';
const crypto = require('node:crypto');

// API keys for signed-in users. Only a SHA-256 digest of each key is kept, so the table never holds a usable key.
function createApiKeys() {
  const owners = new Map(); // digest -> { userId, teamId }
  const digest = (key) => crypto.createHash('sha256').update(key).digest('hex');

  return {
    // Issues a new key for a user of a team and returns it. The caller hands the key to the user; it is not stored.
    issue(userId, teamId) {
      const key = `ct_${crypto.randomBytes(24).toString('base64url')}`;
      owners.set(digest(key), { userId: String(userId), teamId: String(teamId) });
      return key;
    },

    // { userId, teamId } for the owner of this key, or null for an unknown or malformed key.
    whoFor(key) {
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
