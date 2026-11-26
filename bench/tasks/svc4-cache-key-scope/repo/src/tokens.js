'use strict';
const crypto = require('node:crypto');

// Portal tokens. Only a SHA-256 digest of each token is kept.
function createTokens() {
  const byDigest = new Map(); // digest -> member id
  const suspended = new Set();
  const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');
  return {
    issue(memberId) {
      const token = `lt_${crypto.randomBytes(24).toString('base64url')}`;
      byDigest.set(digest(token), String(memberId));
      return token;
    },
    // The member id for a token, or null when the token is unknown or revoked, or the member is suspended.
    memberFor(token) {
      if (typeof token !== 'string' || token.length === 0 || token.length > 200) return null;
      const id = byDigest.get(digest(token));
      return id && !suspended.has(id) ? id : null;
    },
    revoke(token) {
      return typeof token === 'string' && byDigest.delete(digest(token));
    },
    // Used by the club office.
    suspend(memberId) { suspended.add(String(memberId)); },
    reinstate(memberId) { suspended.delete(String(memberId)); },
  };
}

module.exports = { createTokens };
