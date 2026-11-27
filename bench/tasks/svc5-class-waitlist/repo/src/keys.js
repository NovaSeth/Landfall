'use strict';
const crypto = require('node:crypto');

const ROLES = ['member', 'instructor'];

// API keys of the gym app. Only a SHA-256 digest of a key is kept, so the table never holds a usable key.
function createKeys() {
  const byDigest = new Map(); // digest -> { id, role }
  const digest = (key) => crypto.createHash('sha256').update(key).digest('hex');

  return {
    // issue('m-ann', 'member') or issue('i-kim', 'instructor'); returns the key.
    issue(id, role) {
      if (!ROLES.includes(role)) throw new TypeError(`unknown role ${role}`);
      const key = `gy_${crypto.randomBytes(24).toString('base64url')}`;
      byDigest.set(digest(key), { id: String(id), role });
      return key;
    },
    // { id, role } for a key, or null for an unknown or malformed one.
    lookup(key) {
      if (typeof key !== 'string' || key.length === 0 || key.length > 200) return null;
      const account = byDigest.get(digest(key));
      return account ? { ...account } : null;
    },
  };
}

module.exports = { createKeys, ROLES };
