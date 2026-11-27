'use strict';
const crypto = require('node:crypto');

// Tokens of the mechanics and the owner. Only a SHA-256 digest of each token is kept.
function createStaff() {
  const users = new Map(); // digest -> { id, role }
  const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');

  return {
    // Issues a token. role: 'mechanic' or 'owner'.
    issue({ id, role = 'mechanic' }) {
      const token = `ss_${crypto.randomBytes(24).toString('base64url')}`;
      users.set(digest(token), { id: String(id), role: role === 'owner' ? 'owner' : 'mechanic' });
      return token;
    },
    // { id, role } for a known token, or null.
    lookup(token) {
      if (typeof token !== 'string' || token.length === 0 || token.length > 200) return null;
      const user = users.get(digest(token));
      return user ? { ...user } : null;
    },
  };
}

module.exports = { createStaff };
