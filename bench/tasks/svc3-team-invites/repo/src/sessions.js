'use strict';
const crypto = require('node:crypto');

// Browser sessions from the sign-in service: verify(token) gives the user id, or null.
function createSessions() {
  const byDigest = new Map();
  const digest = (t) => crypto.createHash('sha256').update(t).digest('hex');
  return {
    issue(userId) {
      const token = crypto.randomBytes(24).toString('base64url');
      byDigest.set(digest(token), userId);
      return token;
    },
    verify(token) {
      if (typeof token !== 'string' || !token) return null;
      return byDigest.get(digest(token)) ?? null;
    },
  };
}

module.exports = { createSessions };
