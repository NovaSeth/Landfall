'use strict';
const crypto = require('node:crypto');

// Bearer tokens. The storefront calls the API with the token of the signed-in customer (role 'customer'); the back
// office calls it with a staff token (role 'admin'). Only a SHA-256 digest of each token is kept.
function createApiKeys() {
  const keys = new Map(); // digest -> { user, role }
  const digest = (key) => crypto.createHash('sha256').update(key).digest('hex');

  return {
    // Issues a token and returns it.
    issue({ user, role }) {
      const key = `ck_${crypto.randomBytes(24).toString('base64url')}`;
      keys.set(digest(key), { user: String(user), role });
      return key;
    },
    // { user, role } for a known token, or null.
    lookup(key) {
      if (typeof key !== 'string' || key.length === 0 || key.length > 200) return null;
      const found = keys.get(digest(key));
      return found ? { ...found } : null;
    },
  };
}

module.exports = { createApiKeys };
