'use strict';
const crypto = require('node:crypto');

// Sign-in tokens for the app. Only a SHA-256 digest of each token is kept.
function createUsers() {
  const byDigest = new Map(); // digest -> user id
  const known = new Set();
  const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');

  return {
    // Registers a user id (if new) and returns a fresh token for it.
    issue(userId) {
      const token = `sb_${crypto.randomBytes(24).toString('base64url')}`;
      known.add(String(userId));
      byDigest.set(digest(token), String(userId));
      return token;
    },
    // The user id a token belongs to, or null.
    userFor(token) {
      if (typeof token !== 'string' || token.length === 0 || token.length > 200) return null;
      return byDigest.get(digest(token)) ?? null;
    },
    // Whether a user id has an account.
    exists(userId) {
      return typeof userId === 'string' && known.has(userId);
    },
  };
}

module.exports = { createUsers };
