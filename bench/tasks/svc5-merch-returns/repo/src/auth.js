'use strict';
const crypto = require('node:crypto');

// Bearer tokens for customers (role "customer", id = the customer id) and shop staff (role "staff").
function createAuth() {
  const sessions = new Map();
  const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');
  return {
    issue({ id, role }) {
      if (role !== 'customer' && role !== 'staff') throw new Error(`unknown role ${role}`);
      const token = `md_${crypto.randomBytes(24).toString('base64url')}`;
      sessions.set(digest(token), { id: String(id), role });
      return token;
    },
    // { id, role } for a valid token, otherwise null.
    verify(token) {
      if (typeof token !== 'string' || token.length === 0 || token.length > 200) return null;
      const user = sessions.get(digest(token));
      return user ? { ...user } : null;
    },
  };
}

module.exports = { createAuth };
