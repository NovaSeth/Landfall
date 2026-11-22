'use strict';
const crypto = require('node:crypto');

// API keys for teams. Only a SHA-256 digest of each key is kept, so the table never holds a usable key.
function createApiKeys() {
  const teams = new Map(); // digest -> team id
  const digest = (key) => crypto.createHash('sha256').update(key).digest('hex');

  return {
    // Issues a new key for a team id and returns it. The caller hands the key to the team; it is not stored.
    issue(teamId) {
      const key = `cm_${crypto.randomBytes(24).toString('base64url')}`;
      teams.set(digest(key), String(teamId));
      return key;
    },

    // The team id that owns this key, or null for an unknown or malformed key.
    teamFor(key) {
      if (typeof key !== 'string' || key.length === 0 || key.length > 200) return null;
      return teams.get(digest(key)) ?? null;
    },

    // Revokes a key. Returns true when the key existed.
    revoke(key) {
      return typeof key === 'string' && teams.delete(digest(key));
    },
  };
}

module.exports = { createApiKeys };
