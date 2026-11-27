'use strict';
const crypto = require('node:crypto');

const ROLES = new Set(['resident', 'officer', 'admin']);

// Accounts of residents, enforcement officers and the zone admin, with their sign-in tokens. Only a SHA-256 digest of
// each token is kept.
function createAccounts() {
  const byDigest = new Map(); // digest -> account
  const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');

  return {
    // Adds an account { id, role, name, flat, phone } and returns a fresh token for it.
    add(account) {
      if (!ROLES.has(account.role)) throw new Error(`unknown role ${account.role}`);
      const token = `vp_${crypto.randomBytes(24).toString('base64url')}`;
      byDigest.set(digest(token), { ...account });
      return token;
    },
    // The account a token belongs to (a copy), or null.
    userFor(token) {
      if (typeof token !== 'string' || token.length === 0 || token.length > 200) return null;
      const account = byDigest.get(digest(token));
      return account ? { ...account } : null;
    },
  };
}

module.exports = { createAccounts };
