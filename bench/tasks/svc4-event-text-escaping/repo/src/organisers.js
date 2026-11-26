'use strict';
const crypto = require('node:crypto');

// Organisers' API keys. Only a SHA-256 digest of each key is kept.
function createOrganisers() {
  const byDigest = new Map();
  const digest = (key) => crypto.createHash('sha256').update(key).digest('hex');
  return {
    // Registers an organiser and returns a new API key for them.
    issue(id, name) {
      const key = `mo_${crypto.randomBytes(24).toString('base64url')}`;
      byDigest.set(digest(key), { id: String(id), name: String(name) });
      return key;
    },
    // { id, name } for a key, or null.
    whoIs(key) {
      if (typeof key !== 'string' || key.length === 0 || key.length > 200) return null;
      const found = byDigest.get(digest(key));
      return found ? { ...found } : null;
    },
  };
}

module.exports = { createOrganisers };
