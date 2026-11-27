'use strict';
const crypto = require('node:crypto');

// Tokens of the customer app (one account per customer) and of staff (meter readers, billing).
// Only a SHA-256 digest of each token is kept.
function createAuth() {
  const tokens = new Map();
  const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');
  const remember = (identity) => {
    const token = `mr_${crypto.randomBytes(24).toString('base64url')}`;
    tokens.set(digest(token), identity);
    return token;
  };

  return {
    issueCustomer(id, account) {
      return remember({ kind: 'customer', id: String(id), account: String(account) });
    },
    // role: 'reader' or 'billing'
    issueStaff(id, role) {
      if (role !== 'reader' && role !== 'billing') throw new TypeError(`unknown role ${role}`);
      return remember({ kind: 'staff', id: String(id), role });
    },
    identify(token) {
      if (typeof token !== 'string' || token.length === 0 || token.length > 200) return null;
      const identity = tokens.get(digest(token));
      return identity ? { ...identity } : null;
    },
  };
}

module.exports = { createAuth };
