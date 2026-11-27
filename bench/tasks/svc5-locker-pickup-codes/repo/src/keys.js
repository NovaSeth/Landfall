'use strict';
const crypto = require('node:crypto');

const ROLES = ['resident', 'courier', 'kiosk'];

// API keys. Only a SHA-256 digest of a key is kept, so the table never holds a usable key.
function createKeys() {
  const byDigest = new Map(); // digest -> { id, role }
  const digest = (key) => crypto.createHash('sha256').update(key).digest('hex');

  return {
    // Issues a key for an account id with one of the roles resident, courier or kiosk, and returns it.
    issue(id, role) {
      if (!ROLES.includes(role)) throw new TypeError(`unknown role ${role}`);
      const key = `pr_${crypto.randomBytes(24).toString('base64url')}`;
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
