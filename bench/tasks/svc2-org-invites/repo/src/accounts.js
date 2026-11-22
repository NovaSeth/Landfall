'use strict';
const crypto = require('node:crypto');

// User accounts and their API keys. Only a SHA-256 digest of each key is kept, so the table never holds a usable key.
function createAccounts() {
  const byDigest = new Map(); // digest -> { id, email }
  const digest = (key) => crypto.createHash('sha256').update(key).digest('hex');

  return {
    // Creates an account for an e-mail address and returns { id, email, key }. The caller hands the key to the user.
    register(email) {
      const user = { id: `u_${crypto.randomBytes(9).toString('base64url')}`, email: String(email) };
      const key = `ws_${crypto.randomBytes(24).toString('base64url')}`;
      byDigest.set(digest(key), user);
      return { ...user, key };
    },

    // The user { id, email } that owns this key, or null for an unknown or malformed key.
    userFor(key) {
      if (typeof key !== 'string' || key.length === 0 || key.length > 200) return null;
      const user = byDigest.get(digest(key));
      return user ? { ...user } : null;
    },
  };
}

module.exports = { createAccounts };
