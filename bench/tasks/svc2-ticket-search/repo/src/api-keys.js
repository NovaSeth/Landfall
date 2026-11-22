'use strict';
const crypto = require('node:crypto');

// API keys for signed-in users. Only a SHA-256 digest of each key is kept, so the table never holds a usable key.
function createApiKeys() {
  const users = new Map(); // digest -> { userId, tenantId, role }
  const digest = (key) => crypto.createHash('sha256').update(key).digest('hex');

  return {
    // Issues a new key for { userId, tenantId, role } (role 'agent' or 'customer') and returns it.
    issue({ userId, tenantId, role }) {
      if (role !== 'agent' && role !== 'customer') throw new TypeError('role must be agent or customer');
      const key = `hd_${crypto.randomBytes(24).toString('base64url')}`;
      users.set(digest(key), { userId: String(userId), tenantId: String(tenantId), role });
      return key;
    },

    // { userId, tenantId, role } for this key, or null for an unknown or malformed key.
    whoFor(key) {
      if (typeof key !== 'string' || key.length === 0 || key.length > 200) return null;
      const who = users.get(digest(key));
      return who ? { ...who } : null;
    },

    // Revokes a key. Returns true when the key existed.
    revoke(key) {
      return typeof key === 'string' && users.delete(digest(key));
    },
  };
}

module.exports = { createApiKeys };
