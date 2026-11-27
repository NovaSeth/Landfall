'use strict';
const crypto = require('node:crypto');

// Bearer tokens. Each token belongs to one user of one organisation with one role: requester, approver or admin.
// Only a SHA-256 digest of a token is kept.
const ROLES = ['requester', 'approver', 'admin'];

function createTokens() {
  const byDigest = new Map();
  const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');
  return {
    issue({ userId, orgId, role }) {
      if (!ROLES.includes(role)) throw new Error(`unknown role ${role}`);
      const token = `pc_${crypto.randomBytes(24).toString('base64url')}`;
      byDigest.set(digest(token), { id: String(userId), orgId: String(orgId), role });
      return token;
    },
    // { id, orgId, role } for a valid token, otherwise null.
    lookup(token) {
      if (typeof token !== 'string' || token.length === 0 || token.length > 200) return null;
      const user = byDigest.get(digest(token));
      return user ? { ...user } : null;
    },
  };
}

module.exports = { createTokens, ROLES };
