'use strict';
const crypto = require('node:crypto');

const ROLES = ['viewer', 'accountant', 'admin'];

// API keys. Each key belongs to one user of one organisation and carries that user's role. Only a SHA-256 digest of a
// key is kept.
function createApiKeys() {
  const principals = new Map(); // digest -> { userId, orgId, role }
  const digest = (key) => crypto.createHash('sha256').update(key).digest('hex');

  return {
    // Issues a key for { userId, orgId, role } and returns it.
    issue({ userId, orgId, role }) {
      if (!ROLES.includes(role)) throw new Error(`unknown role ${role}`);
      const key = `lk_${crypto.randomBytes(24).toString('base64url')}`;
      principals.set(digest(key), { userId: String(userId), orgId: String(orgId), role });
      return key;
    },

    // { userId, orgId, role } for a key, or null.
    lookup(key) {
      if (typeof key !== 'string' || key.length === 0 || key.length > 200) return null;
      const principal = principals.get(digest(key));
      return principal ? { ...principal } : null;
    },
  };
}

module.exports = { createApiKeys, ROLES };
