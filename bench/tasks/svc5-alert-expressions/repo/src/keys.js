'use strict';
const crypto = require('node:crypto');

const ROLES = ['grower', 'sensor'];

// API keys. Growers are people; a sensor key belongs to one greenhouse. Only a SHA-256 digest of a key is kept.
function createKeys() {
  const byDigest = new Map(); // digest -> { id, role, greenhouse }
  const digest = (key) => crypto.createHash('sha256').update(key).digest('hex');

  return {
    // issue('u-mia', 'grower') or issue('s-north-1', 'sensor', 'north'); returns the key.
    issue(id, role, greenhouse = null) {
      if (!ROLES.includes(role)) throw new TypeError(`unknown role ${role}`);
      if (role === 'sensor' && typeof greenhouse !== 'string') throw new TypeError('a sensor key belongs to a greenhouse');
      const key = `gh_${crypto.randomBytes(24).toString('base64url')}`;
      byDigest.set(digest(key), { id: String(id), role, greenhouse: role === 'sensor' ? greenhouse : null });
      return key;
    },
    // { id, role, greenhouse } for a key, or null for an unknown or malformed one.
    lookup(key) {
      if (typeof key !== 'string' || key.length === 0 || key.length > 200) return null;
      const account = byDigest.get(digest(key));
      return account ? { ...account } : null;
    },
  };
}

module.exports = { createKeys, ROLES };
