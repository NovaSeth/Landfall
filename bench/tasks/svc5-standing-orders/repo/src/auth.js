'use strict';
const crypto = require('node:crypto');

// Access tokens of online-banking customers. A token says who the customer is; what they may do with an account
// comes from the account's holders (owner or viewer).
function createAuth() {
  const byDigest = new Map();
  const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');
  return {
    issue(userId) {
      const token = `ll_${crypto.randomBytes(24).toString('base64url')}`;
      byDigest.set(digest(token), String(userId));
      return token;
    },
    // The user id, or null.
    verify(token) {
      if (typeof token !== 'string' || token.length === 0 || token.length > 200) return null;
      return byDigest.get(digest(token)) ?? null;
    },
  };
}

module.exports = { createAuth };
