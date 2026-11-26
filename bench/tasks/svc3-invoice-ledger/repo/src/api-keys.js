'use strict';
const crypto = require('node:crypto');

// API keys. Each key belongs to one user of one tenant and has a role: 'clerk' (may read and write) or 'viewer'
// (may only read). Only a SHA-256 digest of each key is kept.
function createApiKeys() {
  const keys = new Map(); // digest -> { tenant, user, role }
  const digest = (key) => crypto.createHash('sha256').update(key).digest('hex');

  return {
    // Issues a key and returns it. The caller hands it to the user; it is not stored.
    issue({ tenant, user, role }) {
      const key = `lk_${crypto.randomBytes(24).toString('base64url')}`;
      keys.set(digest(key), { tenant: String(tenant), user: String(user), role });
      return key;
    },
    // { tenant, user, role } for a known key, or null.
    lookup(key) {
      if (typeof key !== 'string' || key.length === 0 || key.length > 200) return null;
      const found = keys.get(digest(key));
      return found ? { ...found } : null;
    },
  };
}

module.exports = { createApiKeys };
