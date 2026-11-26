'use strict';
const crypto = require('node:crypto');

// The user directory: who is behind a bearer token. Only a SHA-256 digest of each token is kept.
function createUsers() {
  const byDigest = new Map();
  const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');

  return {
    // Adds a user ({ id, name, admin }) and returns a new token for them.
    add({ id, name, admin = false }) {
      const token = `pf_${crypto.randomBytes(24).toString('base64url')}`;
      byDigest.set(digest(token), { id: String(id), name: String(name), admin: admin === true });
      return token;
    },

    // The user ({ id, name, admin }) for a token, or null.
    byToken(token) {
      if (typeof token !== 'string' || token.length === 0) return null;
      const user = byDigest.get(digest(token));
      return user ? { ...user } : null;
    },
  };
}

module.exports = { createUsers };
