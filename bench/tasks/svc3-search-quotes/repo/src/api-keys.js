'use strict';
const crypto = require('node:crypto');

// API keys. Only a SHA-256 digest of each key is kept, so the table never holds a usable key.
function createApiKeys() {
  const accounts = new Map(); // digest -> account id
  const digest = (key) => crypto.createHash('sha256').update(key).digest('hex');

  return {
    // Issues a new key for an account id and returns it.
    issue(accountId) {
      const key = `crm_${crypto.randomBytes(24).toString('base64url')}`;
      accounts.set(digest(key), String(accountId));
      return key;
    },
    // The account id of this key, or null for an unknown or malformed key.
    accountFor(key) {
      if (typeof key !== 'string' || key.length === 0 || key.length > 200) return null;
      return accounts.get(digest(key)) ?? null;
    },
  };
}

module.exports = { createApiKeys };
